/* ============================================================================
   Sendy's Kingdom Realm in Three.js: the Realm's overworld as a neon low-poly
   toon world with a third-person chase camera.

   Areas, collision grid, monsters, loot, XP and the save (realm.js: local for a
   guest, the server's for a signed-in Send ID). 1 tile = 1 world unit:
   x = tile column, z = tile row. The world queries (pathEdge, waterAt, ...) are
   kept in the 2D page's pixel space (16 px per tile) so layouts match exactly.

   Static props are merged into a handful of meshes (one per material) at load;
   the player, monsters, drops and effects are ordinary meshes.
   ============================================================================ */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeSendlingHero, makeSendyNpc, makeGlitch, sendyKit, sendyMat, sendyFrame, heroPortrait, propParts, landmark, iconOf as pieceIcon } from '/realm/lib/sendy3d.js';
import { SHOPS, SELL, RECIPES, CONSUMABLES } from './shops.js';
import { CROPS, BUILDS, ALTAR, FARM_ITEMS } from './farm.js';
import { BLOCKS, BLOCK_IDS, MAX_H, unpack, pack, standHeight, blockedAt, raycast, canPlace } from './blocks.js';
import { ARENA_CENTER, ARENA_RADIUS, standY, standBlocked, tomatoArc, TOMATO_GRAVITY, TOMATO_COOLDOWN_MS,
  HAZARDS, TELL_MS, eventsNear, BUFFS, buffAt } from './arena.js';
import * as arenaMod from './arena.js';
import { FLOORS, floorMap, BELOW, ABOVE, SHIFT_1F } from './mine.js';
import { makePortal, makeSprout } from './portal.js';
import { makeSafeCamp } from './safe.js';
import { openFossilDig } from './fossil.js';
import { sfx } from './sfx.js';
import { realmAreas, stitch, hash, distSeg } from '../areas/data.js'; // the areas' layouts (pure: the Universe's land mode reads them too)
import * as CM from '../citadel/combat-math.js'; // the combat numbers: pure, shared with the Sendlands and the server
import { doubler } from '/js/meta/doubletap.js'; // W W nitro and A A / D D dodges, as in Sendy Universe
import { LADDER, PERF, createAutoQuality, createPacer, fpsBadge, pixelRatio } from '/js/meta/perf.js'; // the frame rate: the cap, the counter, the auto lag handler
import { clamp, wrapAngle, mix3 as mix, damp, easeOut } from '../../js/helpers.js';
import { keepPixels } from '/js/vr/see.js';
for (const id of BLOCK_IDS) FARM_ITEMS['block_' + id] = { name: BLOCKS[id].name, emoji: BLOCKS[id].emoji, info: 'Building block · place it on your plot in build mode (G)' };

// Who is playing (realm.js): a guest plays from this device and earns no loot; a signed-in
// Send ID's save, loot and on-chain hero come from the server. No hero yet: the creator first.
const ME = await REALM.ready();
if (!REALM.character()) { location.replace(REALM.leaveFor(REALM.HUB, { view: 'create' })); await new Promise(() => {}); }
const SIGNED = !ME.guest;
REALM.guestChip();
await sendyKit(); // Sendy Universe's asset manifest and Sendling looks (lib/sendy3d.js)

const AREA = REALM.here.area; // the page's own word: /monsterlair is the cave (realm.js)
const PLOT_Q = REALM.here.plot; // which player's clubhouse you're in (history.state)
const T = 16;
const MINI = 4; // minimap pixels per tile

await LOAD.step('Reading the map', 15);
/* ---------- areas: realm/areas/data.js (exits point at the 3D pages) ---------- */
const AREAS = realmAreas({ plot: PLOT_Q });
// The Sendlands live on the Universe's engine now (land mode, /citadel: 8.8 km streamed, js/meta/land/): this page
// never draws them (routes.js sends the old address there too; a stale link lands here and goes on)
if (AREA === 'citadel') { location.replace(`/citadel${location.search}`); await new Promise(() => {}); }
let LANDSYS = null; // the Sendlands' systems (../citadel/index.js start(ctx)): null everywhere else
let LANDFOE = null, LANDDEATH = null, LANDCOMBAT = null; // the Sendlands' foes (../citadel/monsters.js) and falls (../citadel/death.js)
const A = AREAS[AREA] || AREAS.fields;
// a floor of the Mine: its map is generated (mine.js); 1F builds on the old cave map
const MINE = FLOORS[AREA] ? floorMap(AREA, A.map ? (await (await fetch(A.map)).json()).rows : null) : null;
if (MINE) A.size = [MINE.rows[0].length, MINE.rows.length];
const [MAP_W, MAP_H] = A.size || (AREA === 'workshop' ? [14, 10] : [48, 36]);
const CLUB = AREA === 'clubhouse' && PLOT_Q;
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
let pathList = PATHS; // the ground painter narrows this to the paths near each chunk
for (let i = TREES.length - 1; i >= 0; i--) {
  const [tx, ty] = TREES[i];
  const open = A.exits.some(({ edge, range: [a, b] }) =>
    edge === 'n' ? ty <= 2 && tx >= a - 2 && tx <= b + 1 : edge === 's' ? ty >= MAP_H - 3 && tx >= a - 2 && tx <= b + 1
      : (edge === 'w' ? tx <= 2 : tx >= MAP_W - 4) && ty >= a - 2 && ty <= b + 1);
  if (open) TREES.splice(i, 1);
}

/* ---------- monsters (2D stats converted to tiles: speed and aggro / 16) ---------- */
// how far from its centre a monster can be hit (giants are wide)
const reachOf = (m, small, big) => m.cfg.size || (m.cfg.big ? big : small);
const MONSTERS = {
  slime:  { name: 'Slime',      hp: 30,  speed: 1.5,  dmg: 6,  xp: 5,  aggro: 4.4, drop: 'slime_gel', coins: [1, 2] },
  shroom: { name: 'Shroom',     hp: 45,  speed: 1.1,  dmg: 8,  xp: 8,  aggro: 3.8, drop: 'spore_cap', coins: [1, 3] },
  bat:    { name: 'Bat',        hp: 24,  speed: 2.75, dmg: 5,  xp: 7,  aggro: 6,   drop: 'bat_fang', coins: [1, 2], fly: true },
  goblin: { name: 'Goblin',     hp: 60,  speed: 2,    dmg: 12, xp: 15, aggro: 5.5, drop: 'goblin_ear', coins: [3, 5] },
  king:   { name: 'King Slime', hp: 200, speed: 1,    dmg: 18, xp: 60, aggro: 5,   drop: 'royal_jelly', coins: [15, 25], big: true, respawn: 45000 },
  // The arena's house fighter: a person, not a creature. Carries a sword and a fire staff,
  // closes to swing and throws a fireball from range. Only ever spawned in the pit.
  gladiator: { name: 'Gladiator', hp: 150, speed: 2.1, dmg: 8,  xp: 45, aggro: 11, drop: 'laurel', coins: [10, 18], respawn: 25000, human: true, cast: [2.2, 9.5] },
  // The two giants of the Hollow (B2). `size` is their reach in tiles, `tag` how high the name sits.
  // The golem plods, then winds up a ground slam you can see coming and step out of; the queen
  // circles, crouches, and lunges.
  golem_crystal: { name: 'Grak, the Crystal Golem', hp: 1000, speed: 0.9, dmg: 20, xp: 400, aggro: 11, drop: 'golem_core', coins: [120, 160],
    big: true, giant: true, size: 1.6, tag: 3.9, respawn: 120000, slam: { range: 3.4, tell: 1.1, dmg: 34, cd: 4.5 } },
  spider_queen: { name: 'The Spider Queen', hp: 800, speed: 2.0, dmg: 16, xp: 350, aggro: 12, drop: 'queen_silk', coins: [100, 140],
    big: true, giant: true, size: 1.6, tag: 2.6, respawn: 120000, lunge: { near: 3, far: 9, tell: 0.6, speed: 12, time: 0.45, cd: 3.5 } },
};
const LOOT = {
  slime_gel: { name: 'Slime Gel', color: '#6aff8a', emoji: '\u{1F7E2}' }, spore_cap: { name: 'Spore Cap', color: '#ff4a6a', emoji: '\u{1F344}' },
  bat_fang: { name: 'Bat Fang', color: '#f4f0ff', emoji: '\u{1F987}' }, goblin_ear: { name: 'Goblin Ear', color: '#8ad43a', emoji: '\u{1F442}' },
  royal_jelly: { name: 'Royal Jelly', color: '#c06aff', emoji: '\u{1F36F}' },
  laurel: { name: 'Laurel Wreath', color: '#e0d060', emoji: '\u{1F33F}' },
  golem_core: { name: 'Golem Core', color: '#7ae0ff', emoji: '\u{1F48E}' }, queen_silk: { name: 'Queen\'s Silk', color: '#ff6a6a', emoji: '\u{1F578}\u{FE0F}' },
  // fossils from the Blacksmith's dig (fossil.js): materials like the drops, kept by the server
  fossil_amber: { name: 'Old Amber', color: '#ffb03a', emoji: '\u{1F7E0}', fossil: true }, fossil_fern: { name: 'Fern Fossil', color: '#8ad43a', emoji: '\u{1F343}', fossil: true },
  fossil_egg: { name: 'Dino Egg', color: '#f4f0ff', emoji: '\u{1F95A}', fossil: true }, fossil_shell: { name: 'Spiral Shell', color: '#ffd0e0', emoji: '\u{1F41A}', fossil: true },
  fossil_bones: { name: 'Fish Bones', color: '#e0e0e0', emoji: '\u{1F9B4}', fossil: true }, fossil_tooth: { name: 'Giant Tooth', color: '#fff0d0', emoji: '\u{1F9B7}', fossil: true },
};
if (A.tough) for (const k of new Set(A.spawn)) { // a deeper floor: the same monsters, tougher
  const m = MONSTERS[k];
  if (m) MONSTERS[k] = { ...m, hp: Math.round(m.hp * A.tough), dmg: Math.round(m.dmg * A.tough), xp: Math.round(m.xp * A.tough), coins: m.coins.map((g) => Math.round(g * A.tough)) };
}


/* ---------- tiny helpers ---------- */
function vnoise(x, y, s) {
  const gx = x / s, gy = y / s, x0 = Math.floor(gx), y0 = Math.floor(gy);
  const u = (gx - x0) ** 2 * (3 - 2 * (gx - x0)), v = (gy - y0) ** 2 * (3 - 2 * (gy - y0));
  const a = hash(x0, y0, 7), b = hash(x0 + 1, y0, 7), c = hash(x0, y0 + 1, 7), d = hash(x0 + 1, y0 + 1, 7);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/* ---------- world queries (2D pixel space: 16 px per tile) ---------- */
function pathEdge(x, y) {
  const tx = x / T, ty = y / T;
  let best = 1e9;
  for (const s of pathList) best = Math.min(best, distSeg(tx, ty, s) - s[4]);
  return best + (hash(x >> 2, y >> 2, 3) - 0.5) * 0.35 + (hash(x, y, 9) - 0.5) * 0.08;
}
function plankAt(x, y) {
  const tx = x / T, ty = y / T;
  for (let i = PLANKS.length - 1; i >= 0; i--) {
    const [x1, y1, x2, y2] = PLANKS[i];
    if (tx >= x1 && tx < x2 + 1 && ty >= y1 && ty < y2 + 1) return i;
  }
  return -1;
}
function waterAt(x, y) {
  if (PLANKS.length && plankAt(x, y) >= 0) return -1;
  const tx = x / T, ty = y / T;
  for (let i = 0; i < PONDS.length; i++) {
    const p = PONDS[i];
    if (Math.abs(tx - p.cx) > p.rx + 0.3 || Math.abs(ty - p.cy) > p.ry + 0.3) continue;
    const d = ((tx - p.cx) / p.rx) ** 2 + ((ty - p.cy) / p.ry) ** 2 + (hash(x >> 2, y >> 2, 5) - 0.5) * 0.16;
    if (d < 1) return i;
  }
  if (A.sea && A.sea(tx + (hash(x >> 2, y >> 2, 6) - 0.5) * 0.2, ty)) return PONDS.length;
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

if (A.walk) for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) blocked[y][x] = !A.walk[y * MAP_W + x]; // the Sendlands' own grid (land.js)
else for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (isWaterCell(x, y)) blocked[y][x] = true;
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
const tallType = (cx, cy) => {
  for (const [x1, y1, x2, y2, type] of TALL) {
    if (cx < x1 || cx > x2 || cy < y1 || cy > y2) continue;
    const border = cx === x1 || cx === x2 || cy === y1 || cy === y2;
    if (!border || hash(cx, cy, 31) > 0.35) return type;
  }
  return null;
};

await LOAD.step('Painting the ground', 28);
/* ---------- ground texture: painted once from the world queries, 32 px per tile ----------
   Painted in 1024 px chunks (one texture each), so the big stitched map stays fast to paint and
   within GPU texture limits; each chunk only checks the paths that come near it. */
const S = 2, CH = 1024, GW = MAP_W * T * S, GH = MAP_H * T * S;
const groundChunks = []; // { canvas, glow, x, y } in texture pixels
/* Painting the ground is most of the load time (seconds for the big map), and it comes out the same
   every time until the page or the map changes. So the finished chunks are kept in the browser's
   cache under a fingerprint of this page and the map, and the next load (leaving the arena, a
   reload) just draws them back. Any change to the page or map makes a new fingerprint and a repaint. */
const GROUND_CACHE = 'realm-ground', GROUND_AREA = `/__ground/${AREA || 'world'}`;
const fingerprint = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
const GROUND_KEY = await (async () => {
  try { return fingerprint((await (await fetch(location.pathname)).text()) + JSON.stringify(MINE) + `${MAP_W}x${MAP_H}|${S}|sendy-1`); } catch (e) { return null; }
})();
async function loadGround() {
  try {
    const c = await caches.open(GROUND_CACHE), meta = await c.match(`${GROUND_AREA}/meta`);
    if (!meta || !GROUND_KEY) return null;
    const m = await meta.json();
    if (m.key !== GROUND_KEY) return null;
    const draw = async (url, w, h) => {
      const r = await c.match(url);
      if (!r) throw new Error('missing chunk');
      const bmp = await createImageBitmap(await r.blob()), cv = canvasOf(w, h);
      cv.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
      return cv;
    };
    return await Promise.all(m.chunks.map(async (ch, i) => ({ x: ch.x, y: ch.y,
      canvas: await draw(`${GROUND_AREA}/${i}`, ch.w, ch.h), glow: ch.glow ? await draw(`${GROUND_AREA}/${i}g`, ch.w, ch.h) : null })));
  } catch (e) { return null; }
}
async function saveGround() { // after the first frame, in the background
  try {
    if (!GROUND_KEY) return;
    const c = await caches.open(GROUND_CACHE), put = (url, cv) => new Promise((r) => cv.toBlob((b) => r(b && c.put(url, new Response(b))), 'image/webp', 0.92)); // near-lossless, and far quicker to encode than PNG
    for (const [i, ch] of groundChunks.entries()) { await put(`${GROUND_AREA}/${i}`, ch.canvas); if (ch.glow) await put(`${GROUND_AREA}/${i}g`, ch.glow); }
    await c.put(`${GROUND_AREA}/meta`, new Response(JSON.stringify({ key: GROUND_KEY, chunks: groundChunks.map((ch) => ({ x: ch.x, y: ch.y, w: ch.canvas.width, h: ch.canvas.height, glow: !!ch.glow })) })));
  } catch (e) {}
}
const cachedGround = A.land ? [] : await loadGround(); // the Sendlands paint their own ground, near you, as you go (citadel/art.js)
if (cachedGround) groundChunks.push(...cachedGround);
else {
  const GRASS = { grass: [rgb('#69c24a'), rgb('#58ac3e')], town: [rgb('#72c64c'), rgb('#5cb040')], forest: [rgb('#4fa23e'), rgb('#3f8c34')] }; // the Kingdom island's
  const PATH = [rgb('#f1e4c1'), rgb('#e8d3a2')], PATH_LIP = rgb('#c9a86a');
  const BEACH = [rgb('#f4dca4'), rgb('#e6c98c')], SAND = rgb('#eed39a');
  const ASPHALT = [rgb('#2a2450'), rgb('#211c42')], PAINT = rgb('#c6f000'), CURB = rgb('#4f4390'), BRICK = [rgb('#efe0f8'), rgb('#dcc8ee')], BRICK_J = rgb('#a88ac8'); // Send Town's streets
  const DIRT = [rgb('#8a6440'), rgb('#7a5636')], FURROW = rgb('#5a3e28');
  const PLANK = [rgb('#b07a48'), rgb('#946238')], PLANK_J = rgb('#5a3a22');
  const COBBLE = [rgb('#f1e4c1'), rgb('#e2cc9c')], COBBLE_J = rgb('#b8955e'), COBBLE_K = rgb('#fff4dc');
  const ROCK_D = [rgb('#241c34'), rgb('#1a1428')], ROCK_F = [rgb('#4a405e'), rgb('#3c344e')], POOL = [rgb('#1a6a8a'), rgb('#124a6a')];
  const SAND_A = [rgb('#e8cc92'), rgb('#d8b67a')], SAND_RIM = rgb('#c8a66c'), SAND_RED = rgb('#b8452e');
  const DEEP = rgb('#2f6cc0'), RIPPLE = rgb('#6aa8e8'), SHALLOW = rgb('#4c96d6'), FOAM = rgb('#dcf4ff');
  const NONE = [0, 0, 0], G_FOAM = rgb('#2ac8ff'), G_WATER = rgb('#0a1c50'); // glow only underground
  const styleAt = A.groundAt || (() => (TOWN ? 'town' : A.ground || 'grass'));
  const PAD = 10;
  // Per-tile pre-pass: tiles with no water or planks within a tile of them, and tiles well clear of
  // every path, skip those per-pixel queries (most of a big map is plain grass or forest).
  const styleT = [], beachT = new Uint8Array(MAP_W * MAP_H); // beach: 0 none, 1 whole tile, 2 check per pixel
  const dryT = new Uint8Array(MAP_W * MAP_H), farT = new Uint8Array(MAP_W * MAP_H), clearT = new Uint8Array(MAP_W * MAP_H);
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    const dry = !PLANKS.some(([x1, y1, x2, y2]) => tx + 2 > x1 && tx - 1 < x2 + 1 && ty + 2 > y1 && ty - 1 < y2 + 1)
      && !PONDS.some((p) => Math.abs(tx + 0.5 - p.cx) < p.rx + 1.6 && Math.abs(ty + 0.5 - p.cy) < p.ry + 1.6)
      && !(A.sea && [[-1, -1], [2, -1], [-1, 2], [2, 2], [0.5, 0.5], [0.5, -1], [0.5, 2], [-1, 0.5], [2, 0.5]].some(([ox, oy]) => A.sea(tx + ox, ty + oy)));
    dryT[ty * MAP_W + tx] = dry ? 1 : 0;
    let d = 1e9;
    for (const sg of PATHS) d = Math.min(d, distSeg(tx + 0.5, ty + 0.5, sg) - sg[4]);
    clearT[ty * MAP_W + tx] = d > 1.4 ? 1 : 0;
    styleT[ty * MAP_W + tx] = styleAt(tx + 0.5, ty + 0.5);
    const b = A.beach ? [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([ox, oy]) => A.beach(tx + ox, ty + oy)).length : 0;
    beachT[ty * MAP_W + tx] = b === 4 ? 1 : b ? 2 : 0;
  }
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    let all = 1;
    for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = tx + dx, y = ty + dy;
      if (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && !dryT[y * MAP_W + x]) { all = 0; break; }
    }
    farT[ty * MAP_W + tx] = all;
  }
  const tileOf = (px, py) => Math.min(MAP_H - 1, Math.max(0, Math.floor(py / T))) * MAP_W + Math.min(MAP_W - 1, Math.max(0, Math.floor(px / T)));
  const chunkCount = Math.ceil(GH / CH) * Math.ceil(GW / CH);
  for (let cy0 = 0; cy0 < GH; cy0 += CH) for (let cx0 = 0; cx0 < GW; cx0 += CH) {
    await LOAD.tick(28 + 22 * groundChunks.length / chunkCount); // keep the bar moving through the long paint
    const w = Math.min(CH, GW - cx0), h = Math.min(CH, GH - cy0), PW = w + PAD * 2, PH = h + PAD * 2;
    const bx1 = cx0 / S / T - 1, by1 = cy0 / S / T - 1, bx2 = (cx0 + w) / S / T + 1, by2 = (cy0 + h) / S / T + 1;
    pathList = PATHS.filter(([x1, y1, x2, y2, r]) => Math.max(x1, x2) + r + 1 > bx1 && Math.min(x1, x2) - r - 1 < bx2 && Math.max(y1, y2) + r + 1 > by1 && Math.min(y1, y2) - r - 1 < by2);
    // water / plank masks with a margin, so shore foam and sand look across chunk edges (off-map = neither)
    const wet = new Uint8Array(PW * PH), plk = new Int8Array(PW * PH);
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      const gx = cx0 + x - PAD, gy = cy0 + y - PAD, i = y * PW + x;
      if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) { plk[i] = 1; continue; }
      if (dryT[tileOf(gx / S, gy / S)]) { plk[i] = -1; continue; }
      plk[i] = PLANKS.length ? plankAt(gx / S, gy / S) : -1;
      wet[i] = waterAt(gx / S, gy / S) + 1;
    }
    const isDry = (x, y) => x >= 0 && y >= 0 && x < PW && y < PH && !wet[y * PW + x] && plk[y * PW + x] < 0;
    const isWet = (x, y) => x >= 0 && y >= 0 && x < PW && y < PH && wet[y * PW + x] > 0;
    const near = (x, y, test, max) => { for (let d = 1; d <= max; d++) if (test(x, y - d) || test(x - d, y) || test(x + d, y) || test(x, y + d)) return d; return 99; };
    const canvas = canvasOf(w, h), glowC = UNDER ? canvasOf(w, h) : null;
    const img = canvas.getContext('2d').createImageData(w, h), glow = UNDER ? glowC.getContext('2d').createImageData(w, h) : null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const gx = cx0 + x, gy = cy0 + y, mx = x + PAD, my = y + PAD, mi = my * PW + mx, px = gx / S, py = gy / S;
      const tile = tileOf(px, py), n = vnoise((gx & ~1) / S, (gy & ~1) / S, 22), style = styleT[tile], G = GRASS[style] || GRASS.grass;
      let c = beachT[tile] === 1 || (beachT[tile] === 2 && A.beach(px / T, py / T)) ? mix(BEACH[0], BEACH[1], n) : mix(G[0], G[1], n), g = NONE;
      const e = clearT[tile] ? 9 : pathEdge(px, py);
      if (e < 0 && style === 'town') {
        // cobblestones: staggered rows of rounded grey stones with dark mortar, a lighter kerb at the edge
        const row = Math.floor(py / 5), sx = px + (row % 2) * 3.5, col = Math.floor(sx / 7), fx = sx % 7, fy = py % 5;
        c = e > -0.1 ? COBBLE_K : fx < 0.8 || fy < 0.8 ? COBBLE_J : mix(COBBLE[0], COBBLE[1], hash(col, row, 43));
        if (fx > 1.5 && fx < 3 && fy > 1.2 && fy < 2.2 && e <= -0.1) c = mix(c, [255, 255, 255], 0.12); // highlight
      } else if (e < 0) {
        c = e > -0.07 ? PATH_LIP : mix(PATH[0], PATH[1], vnoise(px, py, 9));
        if (hash(gx >> 2, gy >> 2, 44) > 0.94) c = mix(c, [255, 240, 210], 0.25); // pebbles
      } else if (e < 0.08) c = mix(c, [40, 60, 20], 0.3); // soft grass shadow along the edge
      if (wet[mi]) {
        const d = near(mx, my, isDry, 7);
        const ripple = Math.sin(px * 0.32 + Math.sin(py * 0.21) * 2.5 + n * 5) > 0.93;
        c = d <= 2 ? FOAM : d <= 6 ? SHALLOW : ripple ? RIPPLE : DEEP;
        if (PONDS[wet[mi] - 1] && PONDS[wet[mi] - 1].murky) c = [c[0] * 0.5, c[1] * 0.9, c[2] * 0.75];
      } else if (!farT[tile] && plk[mi] < 0 && near(mx, my, isWet, 9) <= 9) c = SAND;
      if (A.grid && !(A.grid.box && (px / T < A.grid.box[0] || py / T < A.grid.box[1] || px / T >= A.grid.box[2] || py / T >= A.grid.box[3]))) {
        const tx = px / T, ty = py / T, kind = gridKind(tx, ty), plot = plotAt(tx, ty);
        if (kind === 'road' || kind === 'cross') c = mix(ASPHALT[0], ASPHALT[1], vnoise(px, py, 6));
        else if (kind === 'line' || kind === 'zebra') c = PAINT;
        else if (kind === 'curb') c = CURB;
        else if (kind === 'walk') {
          const row = Math.floor(py / 8), bx = (px + (row % 2) * 8) % 16;
          c = py % 8 < 0.75 || bx < 0.75 ? BRICK_J : mix(BRICK[0], BRICK[1], hash(Math.floor((px + (row % 2) * 8) / 16), row, 41));
        } else if (plot) c = plot[4] !== 'dirt' && ty % 1 < 0.22 ? FURROW : mix(DIRT[0], DIRT[1], vnoise(px, py, 5));
      }
      if (INDOOR) {
        const row = Math.floor(py / 6), off = (row * 37) % 32, pl = Math.floor((px + off) / 32);
        c = py % 6 < 0.6 || (px + off) % 32 < 0.6 ? PLANK_J : mix(PLANK[0], PLANK[1], hash(pl, row, 51));
      }
      if (CAVE) {
        const cell = (a, b) => (CAVE[Math.floor(b / (S * T))] || '')[Math.floor(a / (S * T))] || '#', ch = cell(gx, gy), n2 = vnoise(px, py, 7);
        if (ch === '#') c = mix(ROCK_D[0], ROCK_D[1], n2);
        else if (ch === '~') {
          const d = near(gx, gy, (a, b) => cell(a, b) !== '~', 6);
          c = d <= 2 ? FOAM : mix(POOL[0], POOL[1], n2); g = d <= 2 ? G_FOAM : G_WATER;
        } else { c = mix(ROCK_F[0], ROCK_F[1], n2); if (hash(px >> 3, py >> 3, 77) > 0.93) c = mix(c, [255, 255, 255], 0.08); }
      }
      if (PIT) { // raked sand in the pit with a painted emblem in the middle; flagstones outside
        const r = Math.hypot(px / T - ARENA_X, py / T - ARENA_Z);
        if (r < ARENA_R) {
          c = mix(SAND_A[0], SAND_A[1], vnoise(px, py, 8));
          if (Math.sin(r * 9) > 0.85) c = mix(c, [150, 110, 60], 0.12); // rake rings
          if (r > 2.9 && r < 3.2) c = SAND_RIM; else if (r > 0.95 && r < 1.2) c = SAND_RED;
          else if (r > ARENA_R - 0.35) c = mix(c, [60, 40, 20], 0.25);
        } else {
          const row = Math.floor(py / 8), bx = (px + (row % 2) * 6) % 12;
          c = py % 8 < 0.8 || bx < 0.8 ? COBBLE_J : mix(COBBLE[0], COBBLE[1], hash(Math.floor((px + (row % 2) * 6) / 12), row, 46));
        }
      }
      const k = (y * w + x) * 4;
      img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
      if (glow) { glow.data[k] = g[0]; glow.data[k + 1] = g[1]; glow.data[k + 2] = g[2]; glow.data[k + 3] = 255; }
    }
    canvas.getContext('2d').putImageData(img, 0, 0);
    if (glow) glowC.getContext('2d').putImageData(glow, 0, 0);
    groundChunks.push({ canvas, glow: glowC, x: cx0, y: cy0 });
  }
  pathList = PATHS;
}

await LOAD.step('Lighting the world', 50);
/* ---------- renderer, scene, lights ---------- */
const canvas = document.getElementById('scene');
// Phones (touch screens) get a lighter frame: fewer pixels, no glow pass, cheaper shadows and
// sparser grass. Desktop is untouched. ?phone=0 / ?phone=1 forces either for testing.
const PHONE = new URLSearchParams(location.search).has('phone') ? new URLSearchParams(location.search).get('phone') !== '0' : matchMedia('(pointer: coarse)').matches;
const renderer = keepPixels(new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
// the device's full resolution (a phone two steps under it): the auto lag handler sets it from here (applyLook, by the
// main loop)
renderer.setPixelRatio(pixelRatio(devicePixelRatio, LADDER[PHONE ? 2 : 0].scale));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // r186 dropped PCFSoftShadowMap

const scene = new THREE.Scene();
scene.background = INDOOR ? new THREE.Color('#1c130c') : UNDER ? new THREE.Color('#07040e') : (() => {
  const c = canvasOf(4, 256), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
  (DAY ? [[0, '#2f5ce6'], [0.5, '#6f86f0'], [0.8, '#b0b8ff'], [1, '#c4c8ff']] : [[0, '#3e0c72'], [0.45, '#9a1f9c'], [0.75, '#c4309f'], [1, '#d6489f']])
    .forEach(([k, cl]) => g.addColorStop(k, cl));
  x.fillStyle = g; x.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
scene.fog = INDOOR ? new THREE.Fog('#1c130c', 40, 90) : UNDER ? new THREE.Fog('#07040e', 8, 30) : DAY ? new THREE.Fog('#aeb2e8', 38, 135) : new THREE.Fog('#b62c9f', 30, 105);
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 400);

const hemi = INDOOR ? new THREE.HemisphereLight('#ffe8c8', '#3a2818', 1.0) : UNDER ? new THREE.HemisphereLight('#9a8ac8', '#1a1028', 0.5) : DAY ? new THREE.HemisphereLight('#e4f1ff', '#6a7a5a', 1.25) : new THREE.HemisphereLight('#ffe0ff', '#5a2a80', 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff2dc', UNDER ? 0.35 : INDOOR ? 0.9 : 2.0);
// underground the player carries a warm lantern light
const lantern = new THREE.PointLight('#ffc890', 14, 10, 1.4);
if (UNDER) scene.add(lantern);
sun.castShadow = true;
sun.shadow.mapSize.set(PHONE ? 1024 : 2048, PHONE ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 90 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), TOWN ? 0.18 : INDOOR ? 0.3 : 0.5, 0.45, TOWN ? 0.9 : 0.78); // barely any glow in town
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------- materials ---------- */
// r186's toon material no longer takes flatShading as a parameter, but still honours the property
// Sendy's toy finish (js/meta/mats.js): glossy flat colour with a soft lime rim, for all the realm's own geometry
const toon = (opts) => sendyMat(opts);

/* ---------- static batch: every prop is merged into one mesh per material ---------- */
const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1), sph: new THREE.SphereGeometry(1, 14, 10), cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  trunk: new THREE.CylinderGeometry(0.7, 1, 1, 8), cone: new THREE.ConeGeometry(1, 1, 10), pyr: new THREE.ConeGeometry(1, 1, 4),
  tri: new THREE.ConeGeometry(1, 1, 3), dod: new THREE.DodecahedronGeometry(1, 0), oct: new THREE.OctahedronGeometry(1, 0),
  tor: new THREE.TorusGeometry(1, 0.28, 8, 20), half: new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
};
for (const k in GEO) if (GEO[k].index) GEO[k] = GEO[k].toNonIndexed();
const BATCH_MATS = {
  toon: toon({ vertexColors: true }),
  flat: toon({ vertexColors: true, flatShading: true }),
  gem: toon({ vertexColors: true, flatShading: true, emissive: '#3a3cff', emissiveIntensity: 0.55 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
};
let parts = {};
const BASE = new THREE.Matrix4(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), SV = new THREE.Vector3();
// Sets the transform every following put() is relative to.
const at = (x, z, ry = 0, s = 1, y = 0) => BASE.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), SV.set(s, s, s));
// Sendy's tone for the realm's own buildings and props: greys and stone lean lilac and plum, colours get more punch
const TONES = new Map(), HSL = {};
function sendyTone(color) {
  let c = TONES.get(color);
  if (c) return c;
  c = new THREE.Color(color);
  c.getHSL(HSL);
  if (HSL.s < 0.25 && HSL.l > 0.08 && HSL.l < 0.92) c.setHSL(0.73, 0.2 + HSL.s, HSL.l);
  else c.setHSL(HSL.h, Math.min(1, HSL.s * 1.15), HSL.l);
  TONES.set(color, c);
  return c;
}
function put(kind, geo, color, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
  M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), SV.set(sx, sy, sz)).premultiply(BASE);
  const g = GEO[geo].clone().applyMatrix4(M4), c = sendyTone(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  (parts[kind] ||= []).push(g);
}
const worldMeshes = []; // the merged scenery, for the camera's line-of-sight test
function flushBatch(target = scene) {
  for (const [kind, list] of Object.entries(parts)) {
    const m = new THREE.Mesh(mergeGeometries(list), BATCH_MATS[kind]);
    m.castShadow = kind !== 'glow';
    m.receiveShadow = true;
    target.add(m);
    if (target === scene && kind !== 'glow') worldMeshes.push(m);
    list.forEach((g) => g.dispose());
  }
  parts = {};
}
// Runs a builder into its own merged group instead of the static batch.
function buildGroup(fn) {
  const saved = parts, g = new THREE.Group();
  parts = {};
  at(0, 0);
  fn();
  flushBatch(g);
  parts = saved;
  return g;
}

/* ---------- prop builders (local origin = footprint centre on the ground, front = +z) ---------- */
const WOOD = '#b0703e', WOOD_DK = '#7a4428', ROCK = TOWN ? '#a09c94' : '#a49ad6', ROCK_DK = TOWN ? '#827e78' : '#8a80c0';
const BUILD = {
  tree_round(r) {
    put('toon', 'trunk', '#8a4a2c', 0, 1.0, 0, 0.3, 2.0, 0.3);
    put('toon', 'sph', '#46bb3c', 0, 2.7, 0, 1.3, 1.15, 1.3);
    put('toon', 'sph', '#5ad048', 0.55, 3.3, 0.3, 0.85);
    put('toon', 'sph', '#38a636', -0.65, 2.45, -0.3, 0.95);
    put('toon', 'sph', '#4fc542', 0.2, 2.35, 0.8, 0.8);
  },
  tree_oak(r) {
    put('toon', 'trunk', '#6a3a24', 0, 1.1, 0, 0.38, 2.2, 0.38);
    put('toon', 'sph', '#2f9a36', 0, 3.0, 0, 1.55, 1.25, 1.55);
    put('toon', 'sph', '#3aae3c', 0.8, 3.4, -0.2, 1.0);
    put('toon', 'sph', '#25862e', -0.8, 2.8, 0.4, 1.05);
  },
  tree_pine(r) {
    put('toon', 'trunk', '#7a3e26', 0, 0.5, 0, 0.24, 1.0, 0.24);
    put('flat', 'cone', '#2fa45a', 0, 2.3, 0, 1.35, 3.4, 1.35);
    put('flat', 'cone', '#3cba66', 0, 3.6, 0, 0.9, 2.2, 0.9);
  },
  bush() {
    put('toon', 'sph', '#3fb83a', 0, 0.35, 0, 0.5, 0.42, 0.5);
    put('toon', 'sph', '#52cc44', 0.25, 0.48, 0.1, 0.32);
    put('toon', 'sph', '#33a032', -0.25, 0.38, 0.15, 0.3);
  },
  stump_tall() { put('toon', 'trunk', '#8a4a2c', 0, 0.35, 0, 0.32, 0.7, 0.32); put('toon', 'cyl', '#e8c08a', 0, 0.71, 0, 0.27, 0.03, 0.27); },
  stump_short() { put('toon', 'trunk', '#8a4a2c', 0, 0.18, 0, 0.34, 0.36, 0.34); put('toon', 'cyl', '#e8c08a', 0, 0.37, 0, 0.29, 0.03, 0.29); },
  boulder(r) { put('flat', 'dod', ROCK, 0, 0.22, 0, 0.48, 0.38, 0.44, 0, r * 6, 0); put('flat', 'dod', ROCK_DK, 0.3, 0.12, 0.2, 0.22); },
  crystal(r) {
    put('flat', 'dod', '#6a5aa8', 0, 0.1, 0, 0.42, 0.2, 0.42);
    put('gem', 'oct', '#7ac8ff', 0, 0.75, 0, 0.26, 0.85, 0.26, 0, r * 3, 0.1);
    put('gem', 'oct', '#a08aff', 0.28, 0.45, 0.1, 0.17, 0.55, 0.17, 0.2, 0, -0.35);
    put('gem', 'oct', '#8ad8ff', -0.25, 0.4, -0.05, 0.15, 0.5, 0.15, -0.1, 0, 0.4);
  },
  house(w, d, wall, roof, trim) {
    const W = w - 0.6, D = d - 0.6, H = 2.4, f = D / 2 + 0.02;
    put('toon', 'box', '#3a2a5a', 0, 0.15, 0, W + 0.2, 0.3, D + 0.2);
    put('toon', 'box', wall, 0, H / 2, 0, W, H, D);
    put('flat', 'pyr', roof, 0, H + 0.95, 0, (W + 0.6) / 1.414, 1.9, (D + 0.6) / 1.414, 0, Math.PI / 4, 0);
    put('glow', 'box', trim, 0, H + 0.02, f + 0.28, W + 0.5, 0.08, 0.08);
    put('toon', 'box', '#5a4a7a', W / 4, H + 1.3, -D / 6, 0.5, 1.3, 0.5);
    put('toon', 'box', '#2a1030', 0, 0.75, f, 0.85, 1.5, 0.06);
    put('glow', 'box', '#ffd84a', 0.25, 0.8, f + 0.04, 0.08, 0.08, 0.04);
    for (const x of [-W / 3, W / 3]) {
      put('toon', 'box', '#2a1838', x, 1.55, f, 0.85, 0.85, 0.06);
      put('glow', 'box', '#ffe56a', x, 1.55, f + 0.02, 0.66, 0.66, 0.06);
    }
    for (const s of [-1, 1]) put('glow', 'box', '#ffe56a', s * (W / 2 + 0.02), 1.55, 0, 0.06, 0.6, 0.6);
  },
  house_a(r, w, d) { BUILD.house(w, d, '#4a3fa8', '#f4f6f0', '#f4f6f0'); },
  house_b(r, w, d) { BUILD.house(w, d, '#3a4a9a', '#2ad0ff', '#c8ff2e'); },
  tavern(r, w, d) {
    BUILD.house(w, d, '#5a2e6a', '#ffb02a', '#ffcf3a');
    put('toon', 'box', WOOD_DK, w / 2 - 0.5, 2.0, d / 2, 0.06, 0.06, 0.7);
    put('glow', 'box', '#c8ff2e', w / 2 - 0.5, 1.65, d / 2 + 0.3, 0.7, 0.45, 0.06);
  },
  cave_entrance(r, w, d) {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (i / 8), x = -Math.cos(a) * 1.7, y = Math.sin(a) * 1.4;
      put('flat', 'dod', i % 2 ? ROCK : '#8a80c0', x, y + 0.3, -0.1, 0.7, 0.65, 0.7, i, i * 0.7, 0);
    }
    put('flat', 'dod', '#7a70b0', 0, 1.2, -0.7, 2.0, 1.4, 0.9);
    put('toon', 'box', '#10041a', 0, 0.7, 0.05, 2.0, 1.4, 0.5);
    put('gem', 'oct', '#7ac8ff', -1.9, 0.5, 0.5, 0.18, 0.6, 0.18, 0, 0, 0.3);
    put('gem', 'oct', '#a08aff', 1.9, 0.55, 0.5, 0.2, 0.7, 0.2, 0, 0, -0.3);
    put('glow', 'box', '#f4f6f0', 0, 1.62, 0.36, 2.2, 0.08, 0.08);
  },
  log() {
    put('toon', 'cyl', '#8a4a2c', 0, 0.33, 0, 0.33, 1.8, 0.33, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) put('toon', 'cyl', '#e8c08a', s * 0.91, 0.33, 0, 0.28, 0.03, 0.28, 0, 0, Math.PI / 2);
  },
  lighthouse() {
    for (let i = 0; i < 5; i++) put('toon', 'cyl', i % 2 ? '#ff3a6a' : '#f8f0ff', 0, 0.5 + i, 0, 0.8 - i * 0.08, 1, 0.8 - i * 0.08);
    put('toon', 'cyl', '#2a1a3a', 0, 5.1, 0, 0.75, 0.15, 0.75);
    put('glow', 'cyl', '#ffe56a', 0, 5.5, 0, 0.42, 0.7, 0.42);
    put('flat', 'pyr', '#ff3a6a', 0, 6.2, 0, 0.6, 0.7, 0.6);
  },
  ship(len, beam, sail, masts) {
    put('toon', 'box', '#6a3420', 0, 0.1, 0, beam, 0.9, len);
    put('flat', 'pyr', '#6a3420', 0, 0.1, len / 2 + 0.4, beam / 1.414, 0.9, 1.2, Math.PI / 2, Math.PI / 4, 0);
    put('toon', 'box', '#c08a5a', 0, 0.57, 0, beam - 0.2, 0.05, len - 0.2);
    put('glow', 'box', '#ffcf3a', 0, 0.6, 0, beam + 0.04, 0.06, len + 0.04);
    masts.forEach((z, i) => {
      put('toon', 'cyl', WOOD_DK, 0, 2.2, z, 0.08, 3.4, 0.08);
      if (sail) put('toon', 'box', sail, 0, 2.4 - i * 0.2, z + 0.05, beam * 0.9, 2.0, 0.05);
    });
  },
  pirate_ship(r, w, d) { BUILD.ship(d * 1.4, 2.4, '#2a1a2a', [-1.2, 1.0]); },
  sloop(r, w, d) { BUILD.ship(d * 1.4, 1.4, '#fff4e0', [0]); },
  rowboat() { BUILD.ship(1.6, 0.8, null, []); },
  palm(r) {
    for (let i = 0; i < 5; i++) put('toon', 'cyl', i % 2 ? '#c08a5a' : '#a8744a', i * i * 0.04, 0.4 + i * 0.72, 0, 0.17 - i * 0.012, 0.75, 0.17 - i * 0.012, 0, 0, -0.08 * i);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      put('flat', 'tri', i % 2 ? '#3fcf4a' : '#2fb042', 0.64 + Math.cos(a) * 0.75, 3.55, Math.sin(a) * 0.75, 0.32, 1.7, 0.1, 0, -a, -1.15);
    }
    put('toon', 'sph', '#6a3a24', 0.7, 3.6, 0, 0.16);
  },
  barrel() {
    put('toon', 'cyl', WOOD, 0, 0.42, 0, 0.32, 0.84, 0.32);
    for (const y of [0.18, 0.66]) put('toon', 'cyl', '#3a2a4a', 0, y, 0, 0.335, 0.06, 0.335);
  },
  crate() { put('toon', 'box', '#c88a52', 0, 0.38, 0, 0.75); put('toon', 'box', WOOD_DK, 0, 0.38, 0, 0.78, 0.1, 0.78); },
  sack() { put('toon', 'sph', '#e0c08a', 0, 0.32, 0, 0.36, 0.34, 0.32); },
  cannon() { put('toon', 'box', WOOD_DK, 0, 0.25, 0, 0.8, 0.4, 0.6); put('toon', 'cyl', '#2a2438', 0, 0.55, 0.2, 0.2, 1.4, 0.2, Math.PI / 2 - 0.2, 0, 0); },
  rope_coil() { put('toon', 'tor', '#d8b07a', 0, 0.1, 0, 0.3, 0.3, 0.5, Math.PI / 2, 0, 0); },
  anchor() { put('toon', 'box', '#3a3450', 0, 0.5, 0, 0.12, 0.9, 0.12); put('toon', 'tor', '#3a3450', 0, 0.25, 0, 0.32, 0.32, 0.5, 0, 0, 0); },
  chest() { put('toon', 'box', '#8a4a2c', 0, 0.25, 0, 0.8, 0.5, 0.55); put('toon', 'box', '#ffcf3a', 0, 0.52, 0, 0.84, 0.1, 0.6); put('glow', 'box', '#ffe56a', 0, 0.35, 0.29, 0.14, 0.16, 0.04); },
  bollard() { put('toon', 'cyl', '#2a2438', 0, 0.25, 0, 0.15, 0.5, 0.15); put('toon', 'sph', '#2a2438', 0, 0.52, 0, 0.18, 0.1, 0.18); },
  buoy() { put('toon', 'sph', '#ff3a5a', 0, 0.1, 0, 0.32); put('toon', 'cyl', '#f8f0ff', 0, 0.1, 0, 0.33, 0.12, 0.33); put('glow', 'sph', '#ffe56a', 0, 0.55, 0, 0.08); },

  // farm
  barn(r, w, d) {
    const W = w - 0.6, D = d - 0.6, H = 2.6, f = D / 2 + 0.02, run = D / 2 + 0.35, L = Math.hypot(run, 1.4), th = Math.atan2(1.4, run);
    put('toon', 'box', '#c8362e', 0, H / 2, 0, W, H, D);
    for (const k of [-1, 1]) put('toon', 'box', '#4a3a4a', 0, H + 0.68, k * run / 2, W + 0.4, 0.14, L, k * th, 0, 0);
    put('toon', 'box', '#f4f0e8', 0, H + 1.42, 0, W + 0.45, 0.14, 0.2);
    put('toon', 'pyr', '#c8362e', 0, H + 0.62, 0, W / 2, 1.3, D / 2 + 0.02, 0, Math.PI / 4, 0);
    put('toon', 'box', '#8a2a24', 0, 1.05, f, 1.8, 2.1, 0.08);
    put('toon', 'box', '#f4f0e8', 0, 1.05, f + 0.05, 1.9, 0.12, 0.04);
    for (const k of [-1, 1]) put('toon', 'box', '#f4f0e8', 0, 1.05, f + 0.06, 2.3, 0.1, 0.04, 0, 0, k * 0.85);
    put('glow', 'box', '#ffe56a', 0, H + 0.45, f + 0.02, 0.6, 0.5, 0.05);
    put('toon', 'cyl', '#e8c860', W / 2 + 0.55, 0.45, f - 0.4, 0.45, 0.9, 0.45);
    put('toon', 'cyl', '#d8b048', W / 2 + 0.5, 0.35, f + 0.45, 0.4, 0.7, 0.4, Math.PI / 2, 0, 0);
  },
  signpost() {
    put('toon', 'box', WOOD_DK, 0, 0.6, 0, 0.12, 1.2, 0.12);
    put('toon', 'box', '#d8a868', 0, 1.15, 0.05, 0.9, 0.45, 0.06);
  },

  // workshop interior
  craft_table(r, w, d) {
    const W = w - 0.3, D = d - 0.5, top = 0.95, wood = '#8a5a32', dark = '#5a3a22';
    put('toon', 'box', wood, 0, top, 0.2, W, 0.14, D);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('toon', 'box', dark, x * (W / 2 - 0.1), top / 2, 0.2 + z * (D / 2 - 0.1), 0.14, top, 0.14);
    put('toon', 'box', dark, 0, 0.3, 0.2, W - 0.2, 0.08, D - 0.2);
    put('toon', 'box', dark, 0, 1.75, -0.45, W, 1.5, 0.08);
    put('toon', 'box', '#a8743f', 0, 1.75, -0.4, W - 0.2, 1.35, 0.03);
    // tools on the pegboard
    put('toon', 'box', '#9aa3b0', -0.8, 1.9, -0.36, 0.08, 0.5, 0.04);
    put('toon', 'box', '#6a4426', -0.8, 1.55, -0.36, 0.07, 0.3, 0.05);
    put('toon', 'box', '#9aa3b0', 0.85, 2.0, -0.36, 0.5, 0.18, 0.03);
    put('toon', 'box', '#6a4426', 1.15, 2.0, -0.36, 0.14, 0.16, 0.05);
    put('toon', 'tor', '#d8b07a', 0.1, 1.95, -0.36, 0.16, 0.16, 0.3);
    // on the bench: hammer, saw, scroll, jars, vise and a glowing rune circle with a floating crystal
    put('toon', 'cyl', '#6a4426', -0.9, top + 0.1, 0.3, 0.03, 0.45, 0.03, 0, 0.4, Math.PI / 2);
    put('toon', 'box', '#5a5c66', -0.75, top + 0.12, 0.45, 0.12, 0.1, 0.24, 0, 0.4, 0);
    put('toon', 'cyl', '#f2e6c8', 0.75, top + 0.1, 0.45, 0.07, 0.6, 0.07, 0, 0.3, Math.PI / 2);
    put('toon', 'cyl', '#5ab4ff', 1.05, top + 0.18, -0.05, 0.09, 0.22, 0.09);
    put('toon', 'cyl', '#6aff8a', 0.85, top + 0.15, -0.1, 0.07, 0.18, 0.07);
    put('toon', 'box', '#3a3a44', -1.15, top + 0.15, -0.05, 0.25, 0.2, 0.3);
    put('glow', 'tor', '#7ae0ff', 0, top + 0.09, 0.15, 0.32, 0.32, 0.2, Math.PI / 2, 0, 0);
    put('gem', 'oct', '#7ac8ff', 0, top + 0.5, 0.15, 0.12, 0.2, 0.12);
  },
  shelf() {
    const dark = '#6a4426';
    put('toon', 'box', dark, 0, 1.25, -0.1, 1.8, 2.5, 0.5);
    put('toon', 'box', '#8a5a32', 0, 1.25, 0.0, 1.62, 2.3, 0.4);
    for (const y of [0.45, 1.1, 1.75]) put('toon', 'box', dark, 0, y, 0.05, 1.66, 0.06, 0.42);
    const jar = ['#c06aff', '#5ab4ff', '#ff4a6a', '#6aff8a', '#ffd23a'];
    for (let i = 0; i < 5; i++) put('toon', 'cyl', jar[i], -0.62 + i * 0.31, 0.62, 0.08, 0.09, 0.26, 0.09);
    for (let i = 0; i < 7; i++) put('toon', 'box', ['#8a2a24', '#2f4ea0', '#3f8a3a', '#a8743f'][i % 4], -0.66 + i * 0.22, 1.33, 0.08, 0.14, 0.4 - (i % 3) * 0.05, 0.3);
    put('toon', 'sph', '#e8dcc0', -0.4, 1.95, 0.08, 0.14);
    put('toon', 'box', '#8a4a2c', 0.4, 1.92, 0.08, 0.5, 0.28, 0.3);
  },
  fireplace() {
    put('toon', 'box', '#8c8478', 0, 1.3, -0.15, 2.0, 2.6, 0.7);
    put('toon', 'box', '#1a120c', 0, 0.6, 0.12, 1.1, 1.0, 0.3);
    put('toon', 'box', '#6a4426', 0, 1.45, 0.25, 2.2, 0.14, 0.4);
    put('toon', 'box', '#8c8478', 0, 2.6, -0.2, 0.9, 1.6, 0.5);
    for (const k of [-1, 1]) put('toon', 'cyl', '#5a3a22', k * 0.15, 0.2, 0.2, 0.08, 0.7, 0.08, 0, k * 0.5, Math.PI / 2);
    put('glow', 'cone', '#ff7a2a', 0, 0.45, 0.2, 0.3, 0.55, 0.3);
    put('glow', 'cone', '#ffd84a', 0, 0.38, 0.22, 0.17, 0.35, 0.17);
  },
  bed() {
    put('toon', 'box', '#6a4426', 0, 0.25, 0, 1.6, 0.5, 2.7);
    put('toon', 'box', '#f2ead8', 0, 0.55, 0, 1.45, 0.2, 2.55);
    put('toon', 'box', '#b8322e', 0, 0.62, 0.35, 1.5, 0.12, 1.8);
    put('toon', 'box', '#ffffff', 0, 0.72, -0.95, 0.9, 0.18, 0.45);
    put('toon', 'box', '#6a4426', 0, 0.7, -1.35, 1.6, 1.0, 0.12);
  },
  table() {
    put('toon', 'cyl', '#9a6a3a', 0, 0.75, 0, 0.8, 0.08, 0.8);
    put('toon', 'cyl', '#6a4426', 0, 0.37, 0, 0.1, 0.74, 0.1);
    for (const k of [-1, 1]) { put('toon', 'cyl', '#8a5a32', k * 1.0, 0.4, 0.1, 0.25, 0.06, 0.25); put('toon', 'cyl', '#6a4426', k * 1.0, 0.2, 0.1, 0.05, 0.4, 0.05); }
    put('toon', 'cyl', '#f2ead8', 0.2, 0.9, 0.1, 0.05, 0.22, 0.05);
    put('glow', 'cone', '#ffd84a', 0.2, 1.06, 0.1, 0.04, 0.1, 0.04);
    put('toon', 'cyl', '#8a5a32', -0.3, 0.86, -0.1, 0.09, 0.16, 0.09);
  },

  // mine
  crystal_blue(r) { BUILD.crystals(r, '#7ac8ff', '#a8e4ff'); },
  crystal_purple(r) { BUILD.crystals(r, '#a08aff', '#d0b8ff'); },
  crystals(r, a, b) {
    put('flat', 'dod', '#3a3050', 0, 0.15, 0, 0.8, 0.3, 0.5);
    [[0, 0, 1.6, 0], [-0.45, 0.1, 1.0, 0.4], [0.5, -0.1, 1.2, -0.35], [0.2, 0.25, 0.8, -0.2], [-0.2, -0.2, 0.9, 0.25]].forEach(([x, z, h, tilt], i) =>
      put('gem', 'oct', i % 2 ? b : a, x, 0.2 + h / 2, z, 0.22, h / 2, 0.22, tilt * 0.6, i, tilt));
  },
  stalagmite_big(r) {
    put('flat', 'cone', '#5a4e78', 0, 1.1, 0, 0.45, 2.2, 0.45, 0, r * 5, 0);
    put('flat', 'cone', '#4a4066', 0.35, 0.5, 0.2, 0.22, 1.0, 0.22);
    put('flat', 'cone', '#4a4066', -0.3, 0.4, -0.15, 0.18, 0.8, 0.18);
  },
  stalagmite_small(r) { put('flat', 'cone', '#5a4e78', 0, 0.5, 0, 0.3, 1.0, 0.3, 0, r * 5, 0); put('flat', 'cone', '#4a4066', 0.25, 0.25, 0.1, 0.14, 0.5, 0.14); },
  node_gold(r) { BUILD.ore(r, '#ffcf3a', true); },
  node_iron(r) { BUILD.ore(r, '#c8d0dc', false); },
  node_crystal(r) { BUILD.ore(r, '#7ac8ff', true); },
  ore(r, c, shiny) {
    put('flat', 'dod', '#52466e', -0.3, 0.4, 0, 0.6, 0.5, 0.55, 0, r * 4, 0);
    put('flat', 'dod', '#463c60', 0.4, 0.3, 0.1, 0.45, 0.4, 0.45, 0, r * 7, 0);
    for (let i = 0; i < 6; i++) put(shiny ? 'gem' : 'flat', 'oct', c, -0.6 + i * 0.22, 0.45 + (i % 2) * 0.25, 0.35 - (i % 3) * 0.12, 0.09);
  },
  boulders(r) { put('flat', 'dod', '#5a4e78', -0.4, 0.4, 0, 0.55); put('flat', 'dod', '#4a4066', 0.4, 0.3, 0.15, 0.45); put('flat', 'dod', '#52466e', 0.05, 0.22, -0.35, 0.3); },
  minecart() {
    put('toon', 'box', '#6a4a3a', 0, 0.5, 0, 1.3, 0.5, 0.8);
    put('toon', 'box', '#9aa3b0', 0, 0.76, 0, 1.36, 0.06, 0.86);
    for (const [x, z] of [[-0.4, 0.42], [0.4, 0.42], [-0.4, -0.42], [0.4, -0.42]]) put('toon', 'cyl', '#2a2438', x, 0.2, z, 0.17, 0.06, 0.17, Math.PI / 2, 0, 0);
    for (let i = 0; i < 5; i++) put('gem', 'oct', '#ffcf3a', -0.4 + i * 0.2, 0.8, (i % 2) * 0.15 - 0.07, 0.12);
  },
  // city pieces
  streetlamp() {
    put('toon', 'cyl', '#2a2a36', 0, 0.1, 0, 0.16, 0.2, 0.16);
    put('toon', 'cyl', '#2a2a36', 0, 1.25, 0, 0.055, 2.3, 0.055);
    put('toon', 'box', '#2a2a36', 0, 2.42, 0, 0.28, 0.06, 0.28);
    put('glow', 'box', '#ffe08a', 0, 2.62, 0, 0.18, 0.34, 0.18);
    put('flat', 'pyr', '#2a2a36', 0, 2.92, 0, 0.22, 0.24, 0.22, 0, Math.PI / 4, 0);
  },
  fountain() {
    put('toon', 'cyl', '#8a7ab8', 0, 0.25, 0, 1.45, 0.5, 1.45);
    put('glow', 'cyl', '#c8ff2e', 0, 0.51, 0, 1.47, 0.03, 1.47);
    put('gem', 'cyl', '#5ab4ff', 0, 0.52, 0, 1.28, 0.04, 1.28);
    put('toon', 'cyl', '#b4a8e0', 0, 1.0, 0, 0.22, 1.1, 0.22);
    put('toon', 'cyl', '#8a7ab8', 0, 1.55, 0, 0.62, 0.14, 0.62);
    put('gem', 'cyl', '#7ac8ff', 0, 1.63, 0, 0.52, 0.03, 0.52);
    put('glow', 'cone', '#bff8ff', 0, 2.0, 0, 0.18, 0.7, 0.18);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; put('glow', 'sph', '#bff8ff', Math.cos(a) * 0.5, 1.3, Math.sin(a) * 0.5, 0.05); }
  },
  lamp() {
    put('toon', 'cyl', '#2a1648', 0, 0.12, 0, 0.18, 0.24, 0.18);
    put('toon', 'cyl', '#2a1648', 0, 1.35, 0, 0.06, 2.5, 0.06);
    put('toon', 'cyl', '#2a1648', 0, 2.62, 0, 0.2, 0.06, 0.2);
    put('glow', 'sph', '#ffe56a', 0, 2.82, 0, 0.2);
    put('glow', 'cyl', '#c8ff2e', 0, 1.3, 0, 0.075, 0.9, 0.075);
  },
  shop(r, w, d) {
    BUILD.house(w, d, '#3a3a8a', '#f4f6f0', '#f4f6f0');
    const W = w - 0.6, f = (d - 0.6) / 2, n = 7, sw = (W + 0.4) / n;
    for (let i = 0; i < n; i++) put('toon', 'box', i % 2 ? '#fff0f8' : '#c8ff2e', -W / 2 - 0.2 + (i + 0.5) * sw, 2.05, f + 0.5, sw, 0.07, 1.0, 0.35, 0, 0);
    put('toon', 'box', WOOD, 0, 0.45, f + 0.7, W * 0.7, 0.9, 0.5);
    ['#ff4a6a', '#ffd23a', '#6aff8a', '#5ab4ff', '#c06aff'].forEach((c, i) => put('toon', 'sph', c, -W * 0.28 + i * W * 0.14, 1.0, f + 0.7, 0.12));
  },
  armoury(r, w, d) {
    BUILD.house(w, d, '#2e2a5a', '#5a5a7a', '#ff9a3a');
    const f = (d - 0.6) / 2;
    put('toon', 'box', '#c0c8e0', -w / 2 + 1.1, 1.5, f + 0.12, 0.7, 0.85, 0.1);
    put('glow', 'box', '#ff9a3a', -w / 2 + 1.1, 1.55, f + 0.18, 0.2, 0.5, 0.04);
    put('glow', 'box', '#c8ff2e', 0, 3.1, f + 0.35, 0.08, 1.4, 0.06, 0, 0, 0.6);
    put('glow', 'box', '#c8ff2e', 0, 3.1, f + 0.35, 0.08, 1.4, 0.06, 0, 0, -0.6);
  },
  hall(r, w, d) {
    const W = w - 0.6, D = d - 0.6, H = 3.6, f = D / 2;
    put('toon', 'box', '#5a4a9a', 0, 0.2, 0.3, W + 0.6, 0.4, D + 1.2);
    put('toon', 'box', '#3a2a7a', 0, 0.4 + H / 2, -0.3, W, H, D - 0.6);
    put('flat', 'pyr', '#ffcf3a', 0, 0.4 + H + 1.2, -0.3, (W + 0.8) / 1.414, 2.4, (D + 0.2) / 1.414, 0, Math.PI / 4, 0);
    put('toon', 'sph', '#ffcf3a', 0, 0.4 + H + 2.6, -0.3, 0.35);
    put('glow', 'box', '#c8ff2e', 0, 0.4 + H, f - 0.6 + 0.02, W + 0.3, 0.1, 0.1);
    for (let i = 0; i < 6; i++) put('toon', 'cyl', '#f0e8ff', -W / 2 + 0.5 + i * (W - 1) / 5, 0.4 + H / 2, f + 0.1, 0.2, H, 0.2);
    put('toon', 'box', '#f0e8ff', 0, 0.45 + H, f + 0.1, W + 0.2, 0.25, 0.6);
    put('toon', 'box', '#1a0a2a', 0, 1.4, f - 0.58, 1.4, 2.0, 0.06);
    put('glow', 'box', '#ffd84a', 0, 2.5, f - 0.56, 1.5, 0.08, 0.06);
    for (const s of [-1, 1]) {
      put('glow', 'box', '#f4f6f0', s * (W / 2 - 1.6), 2.4, f - 0.56, 0.6, 1.6, 0.04);
      put('glow', 'box', '#ffe56a', s * (W / 2 - 1.6), 2.4, f - 0.54, 0.25, 0.25, 0.04);
    }
  },
  crystal_pad() {
    put('glow', 'cyl', '#d08aff', 0, 0.08, 0, 1.6, 0.16, 1.6);
    put('toon', 'cyl', '#5a3aa8', 0, 0.12, 0, 1.42, 0.2, 1.42);
    put('glow', 'cyl', '#b45aff', 0, 0.23, 0, 0.9, 0.02, 0.9);
    put('toon', 'cyl', '#6a4ab8', 0, 0.24, 0, 0.75, 0.04, 0.75);
    [[-0.9, -0.6, 1.1, 0.1], [-0.4, -0.95, 0.8, -0.2], [0.5, -0.9, 1.3, 0.15], [1.0, -0.4, 0.7, -0.25]].forEach(([x, z, h, tilt], i) =>
      put('gem', 'oct', i % 2 ? '#a08aff' : '#7ac8ff', x, 0.2 + h / 2, z, 0.22, h, 0.22, tilt, i, -tilt));
  },
};
// walk-through mine decor (no collision)
// Town pieces in the Phaser city's style: half-timbered cottages with tile roofs, flower boxes and
// blue windows; striped market stalls; a stone town hall with a clock tower; stone fountain and well.
const ROOFS = ['#f4f6f0', '#8e4dff', '#2ed3e6', '#ffb340']; // Sendy's candy roofs
const TOWN_BUILD = {
  cottage(w, d, roof, stone, floors = 1) {
    const W = w - 0.7, D = d - 0.7, H = 2.3 + (floors - 1) * 1.4, f = D / 2 + 0.01, wall = stone ? '#b2ac9e' : '#ecdcb8', beam = '#6a4426';
    put('toon', 'box', '#8c8478', 0, 0.25, 0, W + 0.16, 0.5, D + 0.16);
    put('toon', 'box', wall, 0, 0.5 + (H - 0.5) / 2, 0, W, H - 0.5, D);
    put('toon', 'box', wall, 0, H, 0, W, D / Math.SQRT2, D / Math.SQRT2, Math.PI / 4, 0, 0); // attic gables
    if (!stone) {
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('toon', 'box', beam, x * W / 2, 0.5 + (H - 0.5) / 2, z * D / 2, 0.14, H - 0.5, 0.14);
      for (const y of floors > 1 ? [0.55, H / 2 + 0.3, H] : [0.55, H]) for (const k of [-1, 1]) put('toon', 'box', beam, 0, y, k * f, W + 0.04, 0.12, 0.06);
      for (const k of [-1, 1]) put('toon', 'box', beam, k * W * 0.3, 1.45, f + 0.01, 0.1, 1.5, 0.05, 0, 0, k * 0.55);
    }
    const run = D / 2 + 0.38, L = run * Math.SQRT2;
    for (const k of [-1, 1]) put('toon', 'box', roof, 0, H + D / 2 - run / 2, k * run / 2, W + 0.55, 0.16, L, k * Math.PI / 4, 0, 0);
    put('toon', 'box', mixHex(roof, '#2a1a20', 0.35), 0, H + D / 2 + 0.03, 0, W + 0.6, 0.14, 0.22);
    put('toon', 'box', '#8c8478', W / 4, H + D / 2 - 0.1, -D / 6, 0.42, 1.2, 0.42);
    put('toon', 'box', '#5a5652', W / 4, H + D / 2 + 0.52, -D / 6, 0.48, 0.1, 0.48);
    // door with frame and step
    put('toon', 'box', beam, 0, 0.95, f, 0.95, 1.5, 0.08);
    put('toon', 'box', '#8a5230', 0, 0.92, f + 0.03, 0.75, 1.36, 0.06);
    put('toon', 'sph', '#e0b048', 0.24, 0.9, f + 0.08, 0.04);
    put('toon', 'box', '#8c8478', 0, 0.06, f + 0.3, 1.2, 0.12, 0.5);
    // windows: wood frame, blue glass, flower box
    const xs = W > 3.4 ? [-W / 3, W / 3] : [-W / 3.2, W / 3.2];
    for (const fy of floors > 1 ? [1.55, H - 0.55] : [1.6]) for (const x of xs) {
      put('toon', 'box', beam, x, fy, f + 0.01, 0.74, 0.74, 0.07);
      put('toon', 'box', '#7aaee0', x, fy, f + 0.04, 0.56, 0.56, 0.05);
      put('toon', 'box', beam, x, fy, f + 0.07, 0.05, 0.56, 0.03);
      put('toon', 'box', beam, x, fy, f + 0.07, 0.56, 0.05, 0.03);
      put('toon', 'box', '#7a4a28', x, fy - 0.44, f + 0.12, 0.72, 0.14, 0.18);
      for (let i = 0; i < 4; i++) put('toon', 'sph', ['#ff7aa8', '#ffe066', '#ffffff', '#c08aff'][i], x - 0.26 + i * 0.17, fy - 0.33, f + 0.14, 0.06);
    }
    for (const k of [-1, 1]) {
      put('toon', 'box', beam, k * (W / 2 + 0.01), 1.6, 0, 0.07, 0.7, 0.7);
      put('toon', 'box', '#7aaee0', k * (W / 2 + 0.04), 1.6, 0, 0.05, 0.52, 0.52);
    }
  },
  agent_house(r, w, d) { // a navy-roofed cottage with a glowing door (decor)
    TOWN_BUILD.cottage(w, d, '#2e3f78', false);
    const f = (d - 0.7) / 2 + 0.01;
    put('glow', 'box', '#7fd8ff', 0, 0.92, f + 0.09, 0.62, 1.2, 0.03);
    put('glow', 'box', '#d8f4ff', 0, 0.92, f + 0.11, 0.38, 1.0, 0.02);
    put('toon', 'box', '#6a4426', 0, 2.0, f + 0.18, 1.5, 0.3, 0.06); // the sign board over the door
    put('glow', 'box', '#7fd8ff', 0, 2.0, f + 0.22, 1.3, 0.04, 0.02);
  },
  house_a(r, w, d) { TOWN_BUILD.cottage(w, d, ROOFS[Math.floor(r * 4)], false); },
  house_b(r, w, d) { TOWN_BUILD.cottage(w, d, ROOFS[(Math.floor(r * 4) + 1) % 4], r > 0.5); },
  tavern(r, w, d) {
    TOWN_BUILD.cottage(w, d, '#4f8a3a', false, 2);
    const W = w - 0.7, f = (d - 0.7) / 2;
    for (let i = 0; i < 7; i++) put('toon', 'box', i % 2 ? '#f2ead8' : '#3f8a3a', -W / 2 + (i + 0.5) * (W / 7), 2.0, f + 0.45, W / 7, 0.06, 0.9, 0.4, 0, 0);
    put('toon', 'cyl', '#8a5a32', W / 2 - 0.2, 0.42, f + 0.6, 0.3, 0.84, 0.3);
    put('toon', 'cyl', '#8a5a32', W / 2 - 0.85, 0.42, f + 0.7, 0.3, 0.84, 0.3);
  },
  stall(w, d, a, b, goods) {
    const W = w - 0.6, D = d - 0.6, f = D / 2;
    put('toon', 'box', '#8a5a32', 0, 1.1, -f + 0.1, W, 2.2, 0.14);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('toon', 'box', '#6a4426', x * (W / 2 - 0.07), 1.15, z * (f - 0.07), 0.14, 2.3, 0.14);
    put('toon', 'box', '#9a6a3a', 0, 0.45, f - 0.35, W - 0.3, 0.9, 0.55);
    put('toon', 'box', '#b07a48', 0, 0.92, f - 0.35, W - 0.2, 0.08, 0.65);
    const n = 8;
    for (let i = 0; i < n; i++) put('toon', 'box', i % 2 ? b : a, -W / 2 - 0.15 + (i + 0.5) * ((W + 0.3) / n), 2.3, 0.1, (W + 0.3) / n, 0.07, D + 0.5, 0.18, 0, 0);
    for (let i = 0; i < n; i++) put('toon', 'box', i % 2 ? b : a, -W / 2 - 0.15 + (i + 0.5) * ((W + 0.3) / n), 2.05, f + 0.38, (W + 0.3) / n, 0.32, 0.05);
    put('toon', 'box', '#6a4426', 0, 2.75, f + 0.05, Math.min(1.8, W * 0.6), 0.42, 0.08);
    put('toon', 'box', '#a8784a', 0, 2.75, f + 0.1, Math.min(1.6, W * 0.55), 0.3, 0.04);
    goods.forEach((c, i) => put('toon', 'sph', c, -W * 0.32 + (i % 5) * W * 0.16, 1.05 + Math.floor(i / 5) * 0.02, f - 0.45 + Math.floor(i / 5) * 0.2, 0.11));
  },
  shop(r, w, d, name = '') {
    if (/potion/i.test(name)) TOWN_BUILD.stall(w, d, '#7a4aa8', '#f2ead8', ['#c06aff', '#5ab4ff', '#ff4a6a', '#6aff8a', '#ffd23a', '#c06aff', '#5ab4ff']);
    else if (/seed/i.test(name)) TOWN_BUILD.stall(w, d, '#3f8a3a', '#f2ead8', ['#8a6440', '#e8c860', '#6aa83f', '#8a6440', '#e8c860']);
    else TOWN_BUILD.stall(w, d, '#c8383a', '#f2ead8', ['#e0402e', '#f0952a', '#7ac23a', '#ffd84a', '#e0402e', '#f0952a', '#7ac23a']);
  },
  armoury(r, w, d) { // the smithy: stone cottage, red roof, anvil and forge glow out front
    TOWN_BUILD.cottage(w, d, '#b8432e', true);
    const f = (d - 0.7) / 2;
    put('toon', 'box', '#3a3638', 1.2, 0.35, f + 0.8, 0.5, 0.2, 0.25);
    put('toon', 'box', '#4a4648', 1.2, 0.18, f + 0.8, 0.25, 0.36, 0.2);
    put('toon', 'box', '#6a6260', -1.3, 0.45, f + 0.75, 0.7, 0.9, 0.6);
    put('glow', 'box', '#ff7a2a', -1.3, 0.55, f + 1.06, 0.4, 0.25, 0.02);
  },
  // The arena's public face, standing where Hero Hall used to: a curved two-storey
  // travertine arcade with two arched ways in, red for the sand and blue for the seats.
  colosseum(r, w, d) {
    const W = w - 0.4, f = d / 2 - 0.2, BAYS = 9, bw = W / BAYS;
    put('toon', 'box', '#b3a994', 0, 0.2, 0, W + 1.0, 0.4, d + 0.4); // the stylobate it sits on
    put('toon', 'box', '#c4bba6', 0, 3.7, f - 0.45, W + 0.6, 6.6, 0.5); // the wall the arches are cut into
    for (let t = 0; t < 2; t++) {
      const y0 = 0.4 + t * 3.1, h = 3.1;
      for (let i = 0; i <= BAYS; i++) {
        const x = -W / 2 + bw * i;
        put('toon', 'box', i % 2 ? '#d6cdb9' : '#cfc5af', x, y0 + h / 2, f, bw * 0.34, h, 1.0); // pier
      }
      for (let i = 0; i < BAYS; i++) {
        const x = -W / 2 + bw * (i + 0.5);
        if (t === 0 && (Math.abs(x) < bw * 0.6 || Math.abs(x - 2) < bw * 0.6)) continue; // leave the two ways in
        put('toon', 'box', '#5a5147', x, y0 + h * 0.33, f + 0.46, bw * 0.62, h * 0.66, 0.16);
        put('toon', 'sph', '#5a5147', x, y0 + h * 0.66, f + 0.46, bw * 0.31, bw * 0.34, 0.14);
      }
      put('toon', 'box', '#efe7d4', 0, y0 + h - 0.12, f, W + 0.9, 0.34, 1.3); // storey cornice
    }
    put('toon', 'box', '#dbd2bd', 0, 7.4, f, W + 0.9, 1.6, 1.0); // attic wall
    put('toon', 'box', '#efe7d4', 0, 8.3, f, W + 1.2, 0.3, 1.3);
    for (let i = 0; i <= 6; i++) { // velarium masts along the top
      const x = -W / 2 + (W / 6) * i;
      put('toon', 'cyl', '#8a6a3a', x, 9.1, f, 0.1, 1.4, 0.1);
      put('toon', 'box', '#c8383a', x, 9.9, f, 0.42, 0.42, 0.07);
    }
    // the two ways in, each flagged like the gate it leads to
    for (const [dx, band] of [[0, '#a8302c'], [2, '#3a5ad8']]) {
      put('toon', 'box', '#241f1a', dx, 1.25, f + 0.5, bw * 0.86, 2.1, 0.2);
      put('toon', 'sph', '#241f1a', dx, 2.3, f + 0.5, bw * 0.44, 1.1, 0.18);
      put('toon', 'box', band, dx, 3.3, f + 0.3, 1.5, 0.55, 0.08);
      put('toon', 'box', '#e0b450', dx, 3.3, f + 0.33, 0.34, 0.34, 0.06);
    }
    // the far side of the bowl rising behind the front
    for (const k of [-1, 1]) put('toon', 'box', '#cfc5af', k * (W / 2 - 0.6), 3.8, f - d * 0.8, 1.6, 7.0, 1.6);
  },
  hall(r, w, d) { // stone town hall with a blue roof and a clock tower
    const W = w - 0.6, D = d - 0.6, H = 3.6, f = D / 2 - 0.3;
    put('toon', 'box', '#8c8478', 0, 0.2, 0.3, W + 0.6, 0.4, D + 1.2);
    put('toon', 'box', '#b8b2a4', 0, 0.4 + H / 2, -0.3, W, H, D - 0.6);
    const run = (D - 0.6) / 2 + 0.4;
    for (const k of [-1, 1]) put('toon', 'box', '#3f5ea8', 0, 0.4 + H + (D - 0.6) / 2 - run / 2, -0.3 + k * run / 2, W + 0.5, 0.18, run * Math.SQRT2, k * Math.PI / 4, 0, 0);
    put('toon', 'box', '#b8b2a4', 0, 0.4 + H, -0.3, W, (D - 0.6) / Math.SQRT2, (D - 0.6) / Math.SQRT2, Math.PI / 4, 0, 0);
    put('toon', 'box', '#b8b2a4', 0, 0.4 + H + 1.6, f - 0.4, 1.6, 3.2, 1.4);
    put('flat', 'pyr', '#3f5ea8', 0, 0.4 + H + 3.85, f - 0.4, 1.25, 1.3, 1.15, 0, Math.PI / 4, 0);
    put('toon', 'cyl', '#f4f0e6', 0, 0.4 + H + 2.4, f + 0.31, 0.45, 0.04, 0.45, Math.PI / 2, 0, 0);
    put('toon', 'box', '#2a2420', 0, 0.4 + H + 2.52, f + 0.34, 0.04, 0.3, 0.02);
    put('toon', 'box', '#2a2420', 0.1, 0.4 + H + 2.4, f + 0.34, 0.22, 0.04, 0.02);
    put('toon', 'box', '#6a4426', 0, 1.35, f + 0.01, 1.3, 1.9, 0.1);
    put('toon', 'box', '#8a5230', 0, 1.3, f + 0.05, 1.1, 1.75, 0.06);
    for (let i = 0; i < 3; i++) put('toon', 'box', '#9a968c', 0, 0.12 + i * 0.1, f + 0.5 + i * 0.12 - 0.36, 2.2 - i * 0.3, 0.12, 0.5);
    for (const x of [-W / 3, -W / 6 * 0.9, W / 6 * 0.9, W / 3]) if (Math.abs(x) > 1) for (const y of [1.5, 3.1]) {
      put('toon', 'box', '#6a6460', x, y, f + 0.01, 0.7, 0.85, 0.07);
      put('toon', 'box', '#7aaee0', x, y, f + 0.04, 0.52, 0.66, 0.05);
    }
    for (const k of [-1, 1]) {
      put('toon', 'cyl', '#2a2420', k * 1.5, 1.6, f + 0.5, 0.04, 3.2, 0.04);
      put('toon', 'box', '#2f4ea0', k * 1.5 + k * 0.3, 2.6, f + 0.5, 0.5, 0.9, 0.04);
      put('toon', 'box', '#e0b048', k * 1.5 + k * 0.3, 2.6, f + 0.53, 0.14, 0.2, 0.02);
    }
  },
  fountain() {
    put('toon', 'cyl', '#9a968c', 0, 0.28, 0, 1.45, 0.56, 1.45);
    put('toon', 'cyl', '#b4b0a6', 0, 0.57, 0, 1.5, 0.06, 1.5);
    put('toon', 'cyl', '#5a9ae0', 0, 0.54, 0, 1.28, 0.04, 1.28);
    put('toon', 'cyl', '#9a968c', 0, 1.0, 0, 0.2, 1.1, 0.2);
    put('toon', 'cyl', '#b4b0a6', 0, 1.56, 0, 0.6, 0.14, 0.6);
    put('toon', 'cyl', '#6aaee8', 0, 1.64, 0, 0.5, 0.03, 0.5);
    put('toon', 'cone', '#dff2ff', 0, 1.95, 0, 0.12, 0.55, 0.12);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; put('toon', 'sph', '#cfe8ff', Math.cos(a) * 0.55, 1.3, Math.sin(a) * 0.55, 0.05); }
  },
  crystal_pad() { // the plaza well
    put('toon', 'cyl', '#9a968c', 0, 0.42, 0, 0.85, 0.84, 0.85);
    put('toon', 'cyl', '#2a4a6a', 0, 0.85, 0, 0.68, 0.02, 0.68);
    for (const k of [-1, 1]) put('toon', 'box', '#6a4426', k * 0.75, 1.1, 0, 0.14, 1.9, 0.14);
    for (const k of [-1, 1]) put('toon', 'box', '#8a3a2a', 0, 2.1, k * 0.32, 2.0, 0.1, 0.85, k * 0.6, 0, 0);
    put('toon', 'cyl', '#8a5a32', 0, 1.5, 0, 0.06, 1.5, 0.06, 0, 0, Math.PI / 2);
    put('toon', 'cyl', '#8a5a32', 0.2, 1.2, 0, 0.13, 0.22, 0.13);
  },
  lamp() { BUILD.streetlamp(); },
  bench() {
    put('toon', 'box', '#9a6a3a', 0, 0.42, 0, 1.0, 0.08, 0.38);
    put('toon', 'box', '#9a6a3a', 0, 0.72, -0.17, 1.0, 0.3, 0.06);
    for (const k of [-1, 1]) put('toon', 'box', '#2a2a30', k * 0.42, 0.22, 0, 0.06, 0.44, 0.34);
  },
  planter() {
    put('toon', 'box', '#7a4a28', 0, 0.2, 0, 0.9, 0.4, 0.6);
    put('toon', 'sph', '#4f9a3a', 0, 0.45, 0, 0.42, 0.22, 0.28);
    for (let i = 0; i < 6; i++) put('toon', 'sph', ['#ff8ab4', '#ffffff', '#ffe066'][i % 3], -0.3 + (i % 3) * 0.3, 0.6, (i < 3 ? -0.1 : 0.12), 0.07);
  },
  banner() {
    put('toon', 'cyl', '#2a2420', 0, 1.5, 0, 0.05, 3.0, 0.05);
    put('toon', 'box', '#2a2420', 0.3, 2.9, 0, 0.6, 0.05, 0.05);
    put('toon', 'box', '#2f4ea0', 0.4, 2.35, 0, 0.5, 1.0, 0.04);
    put('toon', 'box', '#e0b048', 0.4, 2.4, 0.03, 0.16, 0.24, 0.02);
  },
  barn: (...a) => BUILD.barn(...a),
};
const mixHex = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

const PROPS = {
  glowshrooms(r) {
    [[0, 0, 1], [0.25, 0.15, 0.7], [-0.2, 0.2, 0.6]].forEach(([x, z, k]) => {
      put('toon', 'cyl', '#e8f0ff', x, 0.12 * k, z, 0.035 * k, 0.24 * k, 0.035 * k);
      put('glow', 'half', '#5affd8', x, 0.23 * k, z, 0.14 * k, 0.09 * k, 0.14 * k);
    });
  },
  bones() { put('toon', 'cyl', '#f2ead8', 0, 0.04, 0, 0.03, 0.5, 0.03, 0, 0.6, Math.PI / 2); put('toon', 'sph', '#f2ead8', 0.2, 0.06, 0.12, 0.07); put('toon', 'sph', '#f2ead8', -0.2, 0.06, -0.12, 0.07); },
  puddle() { put('gem', 'cyl', '#3a8ac8', 0, 0.01, 0, 0.7, 0.02, 0.5); },
  pickaxe() { put('toon', 'cyl', '#8a5a32', 0, 0.05, 0, 0.03, 0.8, 0.03, 0, 0.5, Math.PI / 2); put('toon', 'box', '#9aa3b0', 0.3, 0.06, 0.18, 0.08, 0.06, 0.5, 0, 0.5, 0); },
  beam() {
    for (const x of [-2.35, 2.35]) put('toon', 'box', '#7a4a2a', x, 1.3, 0, 0.25, 2.6, 0.25);
    put('toon', 'box', '#7a4a2a', 0, 2.55, 0, 5.0, 0.28, 0.28);
    put('glow', 'sph', '#ffb03a', 0, 2.3, 0.18, 0.08);
  },
};

await LOAD.step('Building houses and trees', 60);
/* ---------- build the world ---------- */
// ground: a thick slab, with each painted chunk laid on top as its own textured plane
const seaMat = DAY ? toon({ color: '#3f86d8', emissive: '#0a2850' }) : toon({ color: '#4a2ac0', emissive: '#1a0a50' });
{
  const side = toon({ color: UNDER ? '#1a1424' : '#6a5038' });
  const g = new THREE.Mesh(new THREE.BoxGeometry(MAP_W, 2, MAP_H), side);
  g.position.set(MAP_W / 2, -1.001, MAP_H / 2);
  g.receiveShadow = true;
  scene.add(g);
  const px2tile = 1 / (S * T);
  for (const ch of groundChunks) {
    const tex = new THREE.CanvasTexture(ch.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    let mat = toon({ map: tex });
    if (ch.glow) { const gt = new THREE.CanvasTexture(ch.glow); gt.colorSpace = THREE.SRGBColorSpace; mat = toon({ map: tex, emissive: '#ffffff', emissiveMap: gt }); }
    const w = ch.canvas.width * px2tile, h = ch.canvas.height * px2tile;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(ch.x * px2tile + w / 2, 0, ch.y * px2tile + h / 2);
    m.receiveShadow = true;
    scene.add(m);
  }
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(MAP_W / 2, -0.7, MAP_H / 2);
  if (!UNDER && !INDOOR) scene.add(sea);
}

const signs = [...(A.signs || [])]; // named buildings get a floating sign (the Sendlands list theirs; `near` = how close it shows)
const circles = []; // round colliders [x, z, r] on top of the tile grid
const boats = [];   // { g, x, y, z, ph, sail? } bob on the water; sailing ones cruise back and forth
// Trees are Sendy's props (crystal trees, neon palms and puff bushes from Sendy's Universe), instanced: each part
// of each kind is one geometry drawn hundreds of times.
const SENDY_TREES = { tree_pine: ['crystalTree', 1.0], tree_oak: ['neonPalm', 0.8], tree_round: ['bush', 3.2] };
const TREE_KIT = {};
await Promise.all(Object.entries(SENDY_TREES).map(async ([k, [prop, s]]) => {
  const parts = await propParts(prop);
  if (parts) TREE_KIT[k] = { parts, s, spots: [] };
}));
// The town's named buildings are Sendy's own (the Kingdom's Armoury, Hero Hall, Blacksmith… from Sendy's Universe)
const LANDMARKS = { 'The Armory': 'equip', 'Hero Hall': 'hero', 'The Blacksmith': 'craft', 'General Store': 'shop', 'Seed Shop': 'harvest',
  'Fruit Stall': 'kiosk', 'Glowcap Tavern': 'lodge', 'Harvest Inn': 'lodge' };
const BUILT = {};
await Promise.all(placed.filter((p) => TOWN && LANDMARKS[p.name]).map(async (p) => { BUILT[p.name] = await landmark(LANDMARKS[p.name], p.w, p.h); }));
placed.forEach(({ key, tx, ty, w, h, name, ry }) => {
  const r = hash(tx, ty, 71);
  if (BUILT[name]) {
    const m = BUILT[name];
    m.position.set(tx + w / 2, 0, ty + h / 2);
    m.rotation.y = ry || 0;
    scene.add(m);
    signs.push({ x: tx + w / 2, z: ty + h / 2, y: m.userData.height + 0.6, name });
    return;
  }
  if (TREE_KIT[key]) {
    TREE_KIT[key].spots.push([tx + w / 2, ty + h / 2, r * Math.PI * 2, TREE_KIT[key].s * (0.85 + hash(tx, ty, 72) * 0.35)]);
    return;
  }
  if (A.sailing && /ship|sloop|rowboat/.test(key)) {
    boats.push({ g: buildGroup(() => BUILD[key](r, w, h)), x: tx + w / 2, y: 0, z: ty + h / 2, ph: r * 6 });
    return;
  }
  if (name) signs.push({ x: tx + w / 2, z: ty + h / 2, y: key === 'hall' ? 8.2 : 4.9, name });
  if (key === 'fountain') circles.push([tx + w / 2, ty + h / 2, 1.5]);
  if (key === 'fence') {
    const z = ty + 0.65;
    at(0, 0);
    for (let x = tx; x <= tx + w; x++) put('toon', 'box', '#e0a060', x, 0.4, z, 0.14, 0.8, 0.14);
    for (const y of [0.32, 0.62]) put('toon', 'box', WOOD, tx + w / 2, y, z, w, 0.09, 0.06);
    return;
  }
  const tree = key.startsWith('tree');
  at(tx + w / 2, ty + h / 2, tree || key === 'boulder' || key === 'crystal' ? r * Math.PI * 2 : ry || 0, tree ? 0.85 + hash(tx, ty, 72) * 0.35 : 1);
  ((TOWN && TOWN_BUILD[key]) || BUILD[key] || BUILD.crate)(r, w, h, name || '');
});

// One instanced mesh per tree kind per 24-tile chunk, so chunks off screen (or outside the
// shadow camera) are culled instead of drawing every tree on the map every frame.
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  for (const { parts, spots } of Object.values(TREE_KIT)) {
    const chunks = new Map();
    for (const sp of spots) { const k = `${Math.floor(sp[0] / 24)},${Math.floor(sp[1] / 24)}`; (chunks.get(k) || chunks.set(k, []).get(k)).push(sp); }
    for (const list of chunks.values()) for (const { geo, mat } of parts) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach(([x, z, ry, s], i) => im.setMatrixAt(i, m.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(s, s, s))));
      im.computeBoundingSphere();
      im.castShadow = im.receiveShadow = true;
      scene.add(im);
    }
  }
}

// piers and the quay: plank boards (alternating tones) on posts over the water
PLANKS.forEach(([x1, y1, x2, y2, kind]) => {
  at(0, 0);
  for (let y = y1; y <= y2; y++) {
    const face = kind === 'quay' && y === y2;
    put('toon', 'box', face ? '#8a7ab8' : y % 2 ? '#c8925e' : '#b98452', (x1 + x2 + 1) / 2, face ? -0.3 : 0.02, y + 0.5, x2 - x1 + 1, face ? 0.7 : 0.1, 0.94);
  }
  if (kind === 'dock') for (let y = y1 + 1; y <= y2 + 1; y += 2) for (const x of [x1 + 0.1, x2 + 0.9]) put('toon', 'cyl', WOOD_DK, x, -0.3, y, 0.1, 0.8, 0.1);
});

// mine: rock walls along every floor edge, mine-cart rails, decor, wall torches and coloured lights
const flicker = [];
const ceilings = [];
if (CAVE) {
  const cell = (x, y) => (CAVE[y] || '')[x] || '#';
  at(0, 0);
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (cell(x, y) !== '#') continue;
    let edge = false;
    for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2; dx++) if (cell(x + dx, y + dy) !== '#') { edge = true; break; }
    if (!edge) continue;
    const h = 2.3 + hash(x, y, 601) * 1.5;
    put('flat', 'box', hash(x, y, 602) > 0.5 ? '#3a3050' : '#463a5e', x + 0.5, h / 2, y + 0.5, 1.04, h, 1.04);
    if (hash(x, y, 603) > 0.5) put('flat', 'dod', '#54486e', x + 0.5 + (hash(x, y, 604) - 0.5) * 0.4, h, y + 0.5, 0.45 + hash(x, y, 605) * 0.3, 0.32, 0.45);
    if (hash(x, y, 606) > 0.7) put('flat', 'dod', '#2e2642', x + 0.5, 0.15, y + 0.5 + (hash(x, y, 607) - 0.5) * 0.8, 0.45, 0.3, 0.45);
  }
  (A.tracks || []).forEach(([x1, y1, x2, y2]) => {
    const horiz = y1 === y2;
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) for (const o of [0.25, 0.75])
      put('toon', 'box', '#6a4428', horiz ? x + o : x + 0.5, 0.03, horiz ? y + 0.5 : y + o, horiz ? 0.12 : 0.85, 0.05, horiz ? 0.85 : 0.12);
    for (const d of [-0.25, 0.25]) put('toon', 'box', '#a8b0bc', horiz ? (x1 + x2 + 1) / 2 : x1 + 0.5 + d, 0.08, horiz ? y1 + 0.5 + d : (y1 + y2 + 1) / 2, horiz ? x2 - x1 + 1 : 0.05, 0.05, horiz ? 0.05 : y2 - y1 + 1);
  });
  (A.props || []).forEach(([key, tx, ty]) => { at(tx + 0.5, ty + 0.5, key === 'beam' ? 0 : hash(tx, ty, 610) * 6); PROPS[key](); });
  (A.torches || []).forEach(([tx, ty]) => {
    at(tx + 0.5, ty + 0.5);
    put('toon', 'cyl', '#5a3a22', 0, 1.5, 0.5, 0.045, 0.45, 0.045, 0.45, 0, 0);
    put('glow', 'cone', '#ffb03a', 0, 1.8, 0.6, 0.1, 0.24, 0.1);
    put('glow', 'sph', '#fff0a0', 0, 1.74, 0.59, 0.055);
    const l = new THREE.PointLight('#ff9a3a', 9, 8, 1.5);
    l.position.set(tx + 0.5, 1.9, ty + 1.4);
    scene.add(l);
    flicker.push(l);
  });
  (A.lights || []).forEach(([tx, ty, r]) => {
    const l = new THREE.PointLight(r >= 60 ? '#c8d8ff' : r >= 44 ? '#7ab8ff' : '#5affc8', r >= 60 ? 5 : 6, (r / 16) * 1.7, 1.5);
    l.position.set(tx + 0.5, 1.2, ty + 0.5);
    scene.add(l);
  });
  const TIMBER = '#7a4a28', RAIL = '#a06e46';

  const ladder = (h, y0, rungs) => { // two rails and rungs, centred on the origin, facing +z
    for (const sx of [-0.28, 0.28]) put('toon', 'box', RAIL, sx, y0 + h / 2, 0, 0.08, h, 0.08);
    for (let i = 0; i < rungs; i++) put('toon', 'box', RAIL, 0, y0 + 0.25 + (i * (h - 0.4)) / Math.max(1, rungs - 1), 0, 0.56, 0.06, 0.07);
  };
  LADDERS.forEach((l) => {
    const cx = l.x + 0.5, cz = l.y + 0.5;
    if (l.dir === 'down') {
      // a dark square shaft in the floor, a timber collar round it, and the top of the ladder showing
      at(cx, cz);
      put('flat', 'box', '#000000', 0, 0.015, 0, 1.3, 0.02, 1.3);
      for (const [x, z, w, d] of [[0, -0.72, 1.6, 0.16], [0, 0.72, 1.6, 0.16], [-0.72, 0, 0.16, 1.28], [0.72, 0, 0.16, 1.28]])
        put('toon', 'box', TIMBER, x, 0.09, z, w, 0.18, d);
      for (const [x, z] of [[-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]]) put('toon', 'box', '#5a3a22', x, 0.16, z, 0.22, 0.32, 0.22);
      at(cx, cz - 0.25);
      ladder(0.9, -0.3, 3);
    } else {
      // a ladder all the way up into a framed square opening, with daylight-ish glow from the floor above
      const H = 4.6;
      at(cx, cz);
      ladder(H + 0.6, 0, 11);
      const group = buildGroup(() => {
        at(cx, cz);
        for (const [x, z, w, d] of [[0, -1.05, 2.5, 0.6], [0, 1.05, 2.5, 0.6], [-1.05, 0, 0.6, 1.5], [1.05, 0, 0.6, 1.5]])
          put('flat', 'box', '#3a3050', x, H + 0.25, z, w, 0.5, d); // the rock round the hole
        for (const [x, z, w, d] of [[0, -0.7, 1.6, 0.14], [0, 0.7, 1.6, 0.14], [-0.7, 0, 0.14, 1.26], [0.7, 0, 0.14, 1.26]])
          put('toon', 'box', TIMBER, x, H - 0.05, z, w, 0.2, d); // timber frame under the lip
        for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) put('toon', 'box', '#5a3a22', x, H / 2, z, 0.14, H, 0.14);
        for (const [x, z, w, d] of [[0, -0.66, 1.3, 0.06], [0, 0.66, 1.3, 0.06], [-0.66, 0, 0.06, 1.3], [0.66, 0, 0.06, 1.3]])
          put('flat', 'box', '#2e2642', x, H + 1.0, z, w, 1.5, d); // the shaft walls above
        put('glow', 'box', '#fff2c8', 0, H + 1.7, 0, 1.3, 0.04, 1.3); // the lit floor above
      });
      scene.add(group); // its own group: kept out of the camera's line-of-sight test, so it never pulls the camera in
      group.userData.at = [cx, cz];
      ceilings.push(group); // and hidden while the camera is up above the ceiling, looking down through it
      const sun = new THREE.SpotLight('#ffe6b0', 18, 9, 0.5, 0.6, 1.2);
      sun.position.set(cx, 6.2, cz);
      sun.target.position.set(cx, 0, cz);
      scene.add(sun, sun.target);
    }
  });
}

// room shell: timber-framed plaster walls with windows; the front wall is low with a door gap
if (INDOOR) {
  const Wd = MAP_W, H = 3.4, wall = '#ecdcb8', beam = '#6a4426', [g0, g1] = A.exits[0].range;
  at(0, 0);
  put('toon', 'box', wall, Wd / 2, H / 2, 0.25, Wd, H, 0.5);
  for (const x of [0.25, Wd - 0.25]) put('toon', 'box', wall, x, H / 2, MAP_H / 2, 0.5, H, MAP_H);
  for (let x = 0.6; x < Wd; x += 2.2) put('toon', 'box', beam, x, H / 2, 0.52, 0.18, H, 0.06);
  for (let z = 1.5; z < MAP_H; z += 2.4) for (const x of [0.52, Wd - 0.52]) put('toon', 'box', beam, x, H / 2, z, 0.06, H, 0.18);
  put('toon', 'box', beam, Wd / 2, H - 0.12, 0.53, Wd, 0.2, 0.06);
  put('toon', 'box', beam, Wd / 2, 0.1, 0.53, Wd, 0.2, 0.06);
  const win = (x, z, side) => {
    const o = side ? [x, z] : [x, z];
    put('toon', 'box', beam, o[0], 2.0, o[1], side ? 0.1 : 1.35, 1.25, side ? 1.35 : 0.1);
    put('glow', 'box', '#d6eeff', o[0] + (side ? side * 0.04 : 0), 2.0, o[1] + (side ? 0 : 0.05), side ? 0.04 : 1.1, 1.0, side ? 1.1 : 0.04);
    put('toon', 'box', beam, o[0] + (side ? side * 0.07 : 0), 2.0, o[1] + (side ? 0 : 0.08), side ? 0.03 : 0.06, 1.0, side ? 0.06 : 0.03);
    put('toon', 'box', beam, o[0] + (side ? side * 0.07 : 0), 2.0, o[1] + (side ? 0 : 0.08), side ? 0.03 : 1.1, 0.06, side ? 1.1 : 0.03);
  };
  win(3.2, 0.52, 0); win(8.6, 0.52, 0); win(0.52, 4.6, 1); win(Wd - 0.52, 4.6, -1);
  for (const [a, b] of [[0, g0], [g1 + 1, Wd]]) put('toon', 'box', wall, (a + b) / 2, 0.5, MAP_H - 0.25, b - a, 1.0, 0.5);
  for (const x of [g0, g1 + 1]) put('toon', 'box', beam, x, 1.3, MAP_H - 0.25, 0.24, 2.6, 0.55);
  put('toon', 'cyl', '#e0b048', 6.5, 0.012, 5.6, 2.6, 0.02, 1.8);
  put('toon', 'cyl', '#a83a3a', 6.5, 0.02, 5.6, 2.4, 0.03, 1.6);
  const fire = new THREE.PointLight('#ff9a4a', 6, 9, 1.5);
  fire.position.set(12, 1.0, 2.2);
  fire.userData.base = 6;
  scene.add(fire);
  flicker.push(fire);
  const lamp = new THREE.PointLight('#ffd8a0', 5, 14, 1.4);
  lamp.position.set(6.5, 3.0, 5);
  scene.add(lamp);
  at(6.5, 5);
  put('toon', 'cyl', '#2a2420', 0, 3.25, 0, 0.02, 0.5, 0.02);
  put('glow', 'sph', '#ffe8b0', 0, 2.92, 0, 0.16);
  put('toon', 'cone', '#3a3438', 0, 3.05, 0, 0.26, 0.18, 0.26);
  HATCHES.forEach((h) => { // a trapdoor in the floor: a dark shaft in a timber collar, the top of a ladder, and the lid propped open against the wall
    at(h.x + 0.5, h.y + 0.5);
    put('flat', 'box', '#000000', 0, 0.015, 0, 1.3, 0.02, 1.3);
    for (const [x, z, w, d] of [[0, -0.72, 1.6, 0.16], [0, 0.72, 1.6, 0.16], [-0.72, 0, 0.16, 1.28], [0.72, 0, 0.16, 1.28]]) put('toon', 'box', '#7a4a28', x, 0.07, z, w, 0.14, d);
    for (const sx of [-0.28, 0.28]) put('toon', 'box', '#a06e46', sx, 0.15, -0.25, 0.08, 0.9, 0.08);
    for (let i = 0; i < 3; i++) put('toon', 'box', '#a06e46', 0, -0.05 + i * 0.28, -0.25, 0.56, 0.06, 0.07);
    put('toon', 'box', '#8a5a30', 0, 0.74, -0.44, 1.4, 0.07, 1.3, -1.2);
  });
}

// arena: stone pit wall, three tiers of stands with a crowd, a gatehouse on the south side,
// broken columns for cover, braziers, red and blue banners and glowing spawn pads
if (PIT) {
  const R = ARENA_R, gap = (a, half) => Math.abs(wrapAngle(a - Math.PI / 2)) < half; // the gate faces south (+z)
  const ring = (n, rad, fn, half = 0) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; if (!half || !gap(a, half)) fn(a, ARENA_X + Math.cos(a) * rad, ARENA_Z + Math.sin(a) * rad, i); } };
  const along = (a) => -a - Math.PI / 2; // turns a box so its x axis runs along the ring
  at(0, 0);
  // The podium: a smooth travertine barrier around the sand with a painted band and a
  // cornice, the way the real thing separates the arena floor from the first row.
  ring(72, R + 0.4, (a, x, z) => {
    put('toon', 'box', '#d6cdb9', x, 1.15, z, 1.3, 2.3, 0.8, 0, along(a));
    put('toon', 'box', '#a8302c', x, 1.75, z, 1.32, 0.5, 0.86, 0, along(a));  // the painted podium band
    put('toon', 'box', '#efe7d4', x, 2.42, z, 1.34, 0.22, 1.02, 0, along(a)); // cornice
  }, 0.16);

  /* The outer facade: three storeys of arcades, each stepped back a little, with an attic
     wall and the velarium masts on top. The arches are a dark recess with a round head, so
     the rhythm of openings reads as a colosseum rather than a castle wall. */
  const BAYS = 30, RO = R + 6.3, SH = 3.5;
  const wedge = (a, half) => Math.abs(wrapAngle(a - Math.PI / 2)) < half || Math.abs(wrapAngle(a + Math.PI / 2)) < half;
  const bayW = (Math.PI * 2 * RO) / BAYS;
  for (let t = 0; t < 3; t++) {
    const rad = RO - t * 0.35, y0 = t * SH, h = SH, open = h * (t === 2 ? 0.52 : 0.62);
    for (let i = 0; i < BAYS; i++) {
      const a = (i / BAYS) * Math.PI * 2;
      if (wedge(a, 0.26)) continue;
      const x = ARENA_X + Math.cos(a) * rad, z = ARENA_Z + Math.sin(a) * rad, ry = along(a);
      put('toon', 'box', i % 2 ? '#d6cdb9' : '#cfc5af', x, y0 + h / 2, z, bayW * 0.34, h, 1.1, 0, ry); // pier
      const ix = ARENA_X + Math.cos(a + Math.PI / BAYS) * (rad - 0.3), iz = ARENA_Z + Math.sin(a + Math.PI / BAYS) * (rad - 0.3);
      const ia = a + Math.PI / BAYS;
      put('toon', 'box', '#6b6051', ix, y0 + open * 0.42, iz, bayW * 0.52, open * 0.84, 0.5, 0, along(ia)); // the opening
      put('toon', 'sph', '#6b6051', ix, y0 + open * 0.84, iz, bayW * 0.26, bayW * 0.26, 0.25, 0, along(ia)); // its round head
      if (t < 2) put('toon', 'sph', '#e8dfc9', ix, y0 + h * 0.86, iz, 0.26, 0.26, 0.18, 0, along(ia)); // a shield between the storeys
    }
    // the cornice that caps each storey
    ring(BAYS * 2, rad + 0.12, (a, x, z) => {
      if (wedge(a, 0.24)) return;
      put('toon', 'box', '#efe7d4', x, y0 + h - 0.1, z, bayW * 0.56, 0.3, 1.4, 0, along(a));
    });
  }
  // attic wall and the velarium masts that carried the awning
  ring(BAYS * 2, RO - 1.05, (a, x, z) => {
    if (wedge(a, 0.24)) return;
    put('toon', 'box', '#dbd2bd', x, SH * 3 + 0.9, z, bayW * 0.56, 1.8, 1.0, 0, along(a));
  });
  ring(16, RO - 1.0, (a, x, z) => {
    if (wedge(a, 0.3)) return;
    put('toon', 'cyl', '#8a6a3a', x, SH * 3 + 3.1, z, 0.12, 2.6, 0.12);
    put('toon', 'box', '#c8383a', x, SH * 3 + 4.3, z, 0.5, 0.5, 0.08, 0, along(a));
  });
  // Three tiers of stone seating. The seats stay empty: the crowd is other players.
  for (let t = 0; t < 3; t++) {
    const rad = R + 1.6 + t * 1.6, top = 2.6 + t * 1.2;
    ring(72, rad, (a, x, z, i) => {
      put('toon', 'box', t % 2 ? '#c9c0ad' : '#d6cdb9', x, top / 2, z, rad * 0.092, top, 1.6, 0, along(a));
      put('toon', 'box', '#b3a994', x, top + 0.04, z, rad * 0.092, 0.08, 1.62, 0, along(a)); // the lip of the row
    }, 0.24);
  }
  // gatehouse: two towers, a lintel and a raised portcullis over the passage south
  // The two entrances: a Roman triumphal gate, not a castle turret. Piers, an arched
  // head, an entablature and a painted panel over it; the fighters' one keeps its grille.
  const gate = (gx, gz, flip, band, bars) => {
    const f = flip ? -1 : 1;
    for (const sx of [-1, 1]) {
      put('toon', 'box', '#d6cdb9', gx + sx * 2.9, 3.4, gz, 1.7, 6.8, 1.8);
      put('toon', 'box', '#efe7d4', gx + sx * 2.9, 6.95, gz, 2.0, 0.34, 2.1);
      put('toon', 'cyl', '#cfc5af', gx + sx * 2.9, 7.35, gz, 0.9, 0.5, 0.9); // a drum, like a column cap
    }
    put('toon', 'sph', '#6b6051', gx, 4.0, gz - f * 0.12, 2.05, 2.05, 0.3); // the arch head
    put('toon', 'box', '#d6cdb9', gx, 5.9, gz, 7.6, 1.5, 1.5);
    put('toon', 'box', '#efe7d4', gx, 6.8, gz, 8.0, 0.36, 1.8);
    put('toon', 'box', band, gx, 5.9, gz - f * 0.78, 3.0, 0.8, 0.06);
    put('toon', 'box', '#e0b450', gx, 5.9, gz - f * 0.81, 0.55, 0.55, 0.06);
    if (bars) {
      for (let i = 0; i < 7; i++) put('toon', 'box', '#3a3640', gx - 1.8 + i * 0.6, 4.35, gz - f * 0.1, 0.12, 1.5, 0.2);
      put('toon', 'box', '#3a3640', gx, 3.6, gz - f * 0.1, 4.2, 0.12, 0.2);
    }
  };
  gate(ARENA_X, ARENA_Z + R + 0.6, false, '#a8302c', true);
  // broken columns
  ARENA_COLS.forEach(([x, z], i) => {
    const h = 1.6 + hash(i, 0, 133) * 1.4;
    put('toon', 'cyl', '#a8a296', x, 0.18, z, 0.9, 0.36, 0.9);
    put('toon', 'cyl', '#c8c2b6', x, 0.36 + h / 2, z, 0.6, h, 0.6);
    put('toon', 'cyl', '#b0aa9e', x, 0.36 + h + 0.12, z, 0.68, 0.24, 0.68, 0.12, 0, 0.1);
    put('toon', 'box', '#a8a296', x + 1.0, 0.22, z - 0.3, 0.7, 0.44, 0.5, 0.3, i, 0.2); // a fallen chunk
    circles.push([x, z, 0.75]);
  });
  // braziers (a few carry real light) and banners hung on the inner wall face
  let lit = 0;
  ring(8, R - 0.6, (a, x, z, i) => {
    put('toon', 'cyl', '#3a3640', x, 0.7, z, 0.12, 1.4, 0.12);
    put('toon', 'cone', '#3a3640', x, 1.52, z, 0.42, 0.34, 0.42, Math.PI);
    put('glow', 'cone', '#ff8a2a', x, 1.95, z, 0.3, 0.6, 0.3);
    put('glow', 'cone', '#ffe08a', x, 1.85, z, 0.16, 0.36, 0.16);
    circles.push([x, z, 0.35]);
    if (i % 2 === 0 && lit++ < 4) {
      const l = new THREE.PointLight('#ffa050', 6, 9, 1.5);
      l.position.set(x, 2.3, z);
      l.userData.base = 6;
      scene.add(l);
      flicker.push(l);
    }
  }, 0.3);
  ring(8, R - 0.06, (a, x, z) => {
    const team = Math.cos(a) > 0 ? '#c8383a' : '#3a5ad8';
    put('toon', 'box', team, x, 1.55, z, 1.0, 1.6, 0.06, 0, along(a));
    put('toon', 'box', '#e0b450', x - Math.cos(a) * 0.04, 1.7, z - Math.sin(a) * 0.04, 0.4, 0.4, 0.06, 0, along(a));
  }, 0.5);
  // the spectators' entrance on the north side, and the ramp up to the back row
  const sz = ARENA_Z - (R + 5.6) - 0.6;
  gate(ARENA_X, sz, true, '#3a5ad8', false);
  for (let i = 0; i <= 12; i++) { // the ramp deck, drawn as steps
    const t = i / 12, rr = ARENA_R + 5.6 + 2.4 * t;
    put('toon', 'box', i % 2 ? '#b4aea2' : '#a8a296', ARENA_X, 5.0 * (1 - t) / 2, ARENA_Z - rr, 5.0, Math.max(0.08, 5.0 * (1 - t)), 0.3);
  }

  /* A lit lane of chevrons pointing at the way out. The fighters' lane is painted on the
     sand; the crowd's climbs the tiers and the ramp, so each chevron sits at the height of
     the step it is on — sampled at the tile centre, the same basis the floor uses. */
  {
    const dir = STANDS ? -1 : 1; // the crowd leaves north, the fighters south
    const chev = (x, y, z, flip) => {
      for (const sx of [-1, 1]) put('glow', 'box', '#ffd23a', x + sx * 0.75, y, z, 1.5, 0.04, 0.34, 0, sx * flip * 0.62);
    };
    if (STANDS) {
      for (let i = 0; i < 9; i++) {
        const rad = R + 1.2 + i * 0.9, z = ARENA_Z - rad;
        const y = standY(Math.floor(ARENA_X) + 0.5, Math.floor(z) + 0.5);
        chev(ARENA_X, y + 0.07, z, -1);
      }
    } else {
      for (let i = 0; i < 7; i++) chev(ARENA_X, 0.05, ARENA_Z + R - 5.5 + i * 1.7, 1);
    }
    put('glow', 'box', '#ffd23a', ARENA_X, 5.6, ARENA_Z + dir * (R + 0.4), 3.2, 0.5, 0.08); // a lit bar over the arch
  }

  // spawn pads
  ARENA_PADS.forEach(([x, z]) => {
    put('glow', 'tor', '#5affc8', x, 0.06, z, 0.9, 0.9, 0.35, Math.PI / 2);
    put('toon', 'cyl', '#c8e8d8', x, 0.02, z, 0.75, 0.03, 0.75);
  });
}

/* ---------- the colosseum ----------
   Three storeys of arcade on a stepped base, an attic wall above them and the masts that
   carried the awning, all the way round. Each bay is a pair of piers with an engaged column,
   a dark recess and a round head, which is what reads as an arch at this scale — real
   voussoirs cost 7x the geometry and look the same from the ground. The two gates are one
   bay each, taller, flagged red for the sand and blue for the seats. */
if (COLO) {
  const CX = COLO.x, CZ = COLO.z, RO = COLO.r;
  const BAYS = 16, SH = 2.3, bw = (Math.PI * 2 * RO) / BAYS;
  const STONE = ['#cfc3a6', '#c2b699', '#b5a98c'], TRIM = '#e4dbc6', DARK = '#5a5147';
  const along = (a) => -a - Math.PI / 2;
  // west (back down the street) is angle PI, bay 8 of 16: the red gate; the blue is bay 6
  const GATES = [8, 6];
  const bayAngle = (i) => (i / BAYS) * Math.PI * 2;
  at(0, 0);

  // the stepped base it stands on
  for (let k = 0; k < 2; k++) {
    const rad = RO + 0.9 - k * 0.45;
    for (let i = 0; i < BAYS * 2; i++) {
      const a = (i / (BAYS * 2)) * Math.PI * 2;
      put('toon', 'box', k ? '#c6bdac' : '#b9b0a0', CX + Math.cos(a) * rad, 0.12 + k * 0.16, CZ + Math.sin(a) * rad,
        bw * 0.54, 0.2 + k * 0.24, 1.0, 0, along(a));
    }
  }

  for (let i = 0; i < BAYS; i++) {
    const a = bayAngle(i), ry = along(a);
    const x = CX + Math.cos(a) * RO, z = CZ + Math.sin(a) * RO;
    const gate = GATES.includes(i);
    for (let t = 0; t < 3; t++) {
      const y0 = 0.4 + t * SH, face = STONE[t % 3];
      if (gate && t < 2) continue; // the gate takes the bottom two storeys as one opening
      // the piers either side, with an engaged column and its cap on the outer face
      for (const sy of [-1, 1]) {
        const px = CX + Math.cos(a + sy * (bw * 0.33) / RO) * RO, pz = CZ + Math.sin(a + sy * (bw * 0.33) / RO) * RO; // from the centre, not from x
        put('toon', 'box', face, px, y0 + SH / 2, pz, bw * 0.3, SH, 1.0, 0, ry);
        put('toon', 'cyl', STONE[0], px + Math.cos(a) * 0.48, y0 + SH * 0.45, pz + Math.sin(a) * 0.48, bw * 0.1, SH * 0.82, bw * 0.1);
        put('toon', 'cyl', TRIM, px + Math.cos(a) * 0.48, y0 + SH * 0.89, pz + Math.sin(a) * 0.48, bw * 0.13, SH * 0.07, bw * 0.13);
      }
      // the opening: a dark recess with a round head
      put('toon', 'box', DARK, x + Math.cos(a) * 0.3, y0 + SH * 0.33, z + Math.sin(a) * 0.3, bw * 0.5, SH * 0.66, 0.5, 0, ry);
      put('toon', 'sph', DARK, x + Math.cos(a) * 0.3, y0 + SH * 0.66, z + Math.sin(a) * 0.3, bw * 0.25, bw * 0.28, 0.25, 0, ry);
      put('toon', 'box', TRIM, x + Math.cos(a) * 0.1, y0 + SH - 0.1, z + Math.sin(a) * 0.1, bw * 1.02, 0.22, 1.25, 0, ry);
    }
    if (gate) { // one tall arch, flagged for where it leads
      const band = i === GATES[0] ? '#a8302c' : '#3a5ad8';
      for (const sy of [-1, 1]) {
        const px = CX + Math.cos(a + sy * (bw * 0.36) / RO) * RO, pz = CZ + Math.sin(a + sy * (bw * 0.36) / RO) * RO;
        put('toon', 'box', STONE[0], px, 0.4 + SH, pz, bw * 0.36, SH * 2, 1.15, 0, ry);
      }
      put('toon', 'box', DARK, x + Math.cos(a) * 0.4, 0.4 + SH * 0.62, z + Math.sin(a) * 0.4, bw * 0.56, SH * 1.24, 0.5, 0, ry);
      put('toon', 'sph', DARK, x + Math.cos(a) * 0.4, 0.4 + SH * 1.24, z + Math.sin(a) * 0.4, bw * 0.28, bw * 0.34, 0.25, 0, ry);
      put('toon', 'box', TRIM, x + Math.cos(a) * 0.1, 0.4 + SH * 2 - 0.12, z + Math.sin(a) * 0.1, bw * 1.04, 0.28, 1.35, 0, ry);
      put('toon', 'box', band, x + Math.cos(a) * 0.66, 0.4 + SH * 1.62, z + Math.sin(a) * 0.66, bw * 0.5, 0.9, 0.08, 0, ry);
      put('toon', 'box', '#e0b450', x + Math.cos(a) * 0.7, 0.4 + SH * 1.62, z + Math.sin(a) * 0.7, 0.3, 0.3, 0.06, 0, ry);
    }
  }

  // attic wall, its cornice, and the velarium masts
  const top = 0.4 + 3 * SH;
  for (let i = 0; i < BAYS; i++) {
    const a = bayAngle(i), ry = along(a), x = CX + Math.cos(a) * RO, z = CZ + Math.sin(a) * RO;
    put('toon', 'box', STONE[1], x, top + SH * 0.38, z, bw * 1.02, SH * 0.76, 0.9, 0, ry);
    put('toon', 'box', STONE[0], x + Math.cos(a) * 0.14, top + SH * 0.38, z + Math.sin(a) * 0.14, bw * 0.18, SH * 0.76, 0.75, 0, ry);
    if (i % 2 === 0) put('toon', 'box', DARK, x + Math.cos(a) * 0.43, top + SH * 0.45, z + Math.sin(a) * 0.43, bw * 0.28, SH * 0.24, 0.2, 0, ry);
    put('toon', 'box', TRIM, x + Math.cos(a) * 0.08, top + SH * 0.8, z + Math.sin(a) * 0.08, bw * 1.04, 0.3, 1.2, 0, ry);
    if (i % 2 === 0) {
      put('toon', 'cyl', '#8a6a3a', x - Math.cos(a) * 0.2, top + SH * 0.8 + 0.9, z - Math.sin(a) * 0.2, 0.08, 1.7, 0.08);
      put('toon', 'box', '#c8383a', x - Math.cos(a) * 0.2, top + SH * 0.8 + 1.75, z - Math.sin(a) * 0.2, 0.36, 0.36, 0.06, 0, ry);
    }
  }
  // the inner face, so looking in over the gate shows seating and not an empty shell
  for (let i = 0; i < BAYS * 2; i++) {
    const a = (i / (BAYS * 2)) * Math.PI * 2, rad = RO - 1.5;
    put('toon', 'box', STONE[2], CX + Math.cos(a) * rad, 2.2, CZ + Math.sin(a) * rad, bw * 0.54, 4.4, 1.0, 0, along(a));
    put('toon', 'box', STONE[1], CX + Math.cos(a) * (rad - 1.0), 1.5, CZ + Math.sin(a) * (rad - 1.0), bw * 0.54, 3.0, 1.0, 0, along(a));
    put('toon', 'box', '#d8b878', CX + Math.cos(a) * (rad - 2.0), 0.05, CZ + Math.sin(a) * (rad - 2.0), bw * 0.6, 0.1, 1.6, 0, along(a));
  }
  put('toon', 'cyl', '#d8b878', CX, 0.06, CZ, RO - 3.2, 0.12, RO - 3.2); // a glimpse of sand inside
}

// flowers: little lollipops in clusters, like the 2D page
const FLOWER_COLORS = ['#ff6ad5', '#ffd23a', '#5ab4ff', '#ffffff'];
FLOWERS.forEach(([fx, fy], n) => {
  for (let k = 0; k < 6; k++) {
    const a = hash(n, k, 51) * Math.PI * 2, rr = hash(n, k, 52) * 2.2;
    const x = fx + 0.5 + Math.cos(a) * rr, z = fy + 0.5 + Math.sin(a) * rr, cx = Math.floor(x), cy = Math.floor(z);
    if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H || blocked[cy][cx] || tallType(cx, cy)) continue;
    if (pathEdge(x * T, z * T) < 0.35 || waterAt(x * T, z * T) >= 0 || gridKind(x, z) || plotAt(x, z)) continue;
    const hgt = 0.3 + hash(n, k, 54) * 0.3;
    at(x, z);
    put('toon', 'cyl', '#2f8a2a', 0, hgt / 2, 0, 0.022, hgt, 0.022);
    put('toon', 'sph', FLOWER_COLORS[Math.floor(hash(n, k, 53) * 4)], 0, hgt + 0.06, 0, 0.1);
  }
});

// woods decor: mushroom trios (ferns become grass tufts below)
const tuftSpots = [];
(A.decorList || Object.entries(A.decor || {}).map(([key, count]) => ({ key, count, box: [0, 0, MAP_W, MAP_H] }))).forEach(({ key, count, box: [bx1, by1, bx2, by2] }, s) => {
  for (let n = 0, tries = 0; n < count && tries < count * 20; tries++) {
    const x = bx1 + hash(tries, s, 101) * (bx2 - bx1), z = by1 + hash(tries, s, 102) * (by2 - by1), cx = Math.floor(x), cy = Math.floor(z);
    if (blocked[cy][cx] || pathEdge(x * T, z * T) < 0.3 || waterAt(x * T, z * T) >= 0) continue;
    n++;
    if (key === 'fern') { for (let i = 0; i < 7; i++) tuftSpots.push([x + (hash(n, i, 103) - 0.5) * 0.4, z + (hash(n, i, 104) - 0.5) * 0.4, 1.3]); continue; }
    at(x, z, hash(n, s, 105) * 6);
    [[0, 0, 1], [0.18, 0.1, 0.7], [-0.12, 0.16, 0.6]].forEach(([ox, oz, k]) => {
      put('toon', 'cyl', '#fff0d8', ox, 0.09 * k, oz, 0.04 * k, 0.18 * k, 0.04 * k);
      put('toon', 'half', '#ff4a6a', ox, 0.17 * k, oz, 0.13 * k, 0.09 * k, 0.13 * k);
    });
  }
});

// exit gates: neon arches at each opening, with a floating label
const gates = [];
A.exits.forEach(({ edge, range: [a, b], name }) => {
  const mid = (a + b + 1) / 2, half = (b - a + 1) / 2;
  const [x, z, ry] = edge === 'n' ? [mid, 0.4, 0] : edge === 's' ? [mid, MAP_H - 0.4, 0] : edge === 'w' ? [0.4, mid, Math.PI / 2] : [MAP_W - 0.4, mid, Math.PI / 2];
  // its own group, so it can hide whenever the camera is behind it (outside the map)
  const arch = buildGroup(TOWN ? () => {
    for (const s of [-1, 1]) {
      put('toon', 'box', '#a8a294', s * half, 1.4, 0, 0.6, 2.8, 0.6);
      put('toon', 'box', '#8c8478', s * half, 2.86, 0, 0.72, 0.14, 0.72);
      put('flat', 'pyr', '#7a7268', s * half, 3.12, 0, 0.5, 0.4, 0.5, 0, Math.PI / 4, 0);
    }
    put('toon', 'box', '#6a4426', 0, 2.55, 0, half * 2, 0.24, 0.24);
    put('toon', 'box', '#8a5a32', 0, 2.15, 0.14, 1.6, 0.45, 0.06);
  } : () => {
    for (const s of [-1, 1]) {
      put('toon', 'box', '#2a1648', s * half, 1.5, 0, 0.32, 3, 0.32);
      put('glow', 'box', '#c8ff2e', s * half, 1.5, 0.17, 0.08, 2.9, 0.04);
      put('glow', 'box', '#c8ff2e', s * half, 1.5, -0.17, 0.08, 2.9, 0.04);
    }
    put('toon', 'box', '#2a1648', 0, 3.1, 0, half * 2 + 0.5, 0.36, 0.36);
    put('glow', 'box', '#f4f6f0', 0, 3.1, 0.19, half * 2 + 0.4, 0.1, 0.04);
    put('glow', 'box', '#f4f6f0', 0, 3.1, -0.19, half * 2 + 0.4, 0.1, 0.04);
  });
  arch.position.set(x, 0, z);
  arch.rotation.y = ry;
  if (!INDOOR) scene.add(arch);
  gates.push({ x, z, y: INDOOR ? 2.2 : 3.6, name, arch: INDOOR ? null : arch, edge });
});
(A.doors || []).forEach((d) => gates.push({ x: d.x + d.w / 2, z: d.y, y: 2.4, name: d.name }));

// backdrop: spiky purple mountains and neon towers at night; by day Sendy's mountain ring, violet with neon crests
at(0, 0);
for (let i = 0; i < (UNDER || INDOOR ? 0 : 140); i++) {
  const a = (i / 140) * Math.PI * 2 + hash(i, 1, 201) * 0.04, rr = Math.hypot(MAP_W, MAP_H) / 2 + 32 + hash(i, 2, 202) * 26, h = 9 + hash(i, 3, 203) * 20;
  const x = MAP_W / 2 + Math.cos(a) * rr, z = MAP_H / 2 + Math.sin(a) * rr * 0.85, sx = 2 + hash(i, 5, 205) * 2.5, sz = 2 + hash(i, 6, 206) * 2.5, ry = hash(i, 7, 207) * 3;
  if (DAY) {
    const w = 2.2;  // broader peaks by day
    put('flat', 'pyr', hash(i, 4, 204) > 0.5 ? '#5a4a9a' : '#6a58b0', x, h / 2 - 1, z, sx * w, h, sz * w, 0, ry, 0);
    put('glow', 'pyr', hash(i, 8, 208) > 0.5 ? '#f4f6f0' : '#00e5ff', x, h - 1 - h * 0.1, z, sx * w * 0.2, h * 0.2, sz * w * 0.2, 0, ry, 0);
  } else put('flat', 'pyr', hash(i, 4, 204) > 0.5 ? '#6a2aa8' : '#8a3abe', x, h / 2 - 1, z, sx, h, sz, 0, ry, 0);
}
for (let i = 0; i < (DAY || UNDER || INDOOR ? 0 : 9); i++) {
  const a = (i / 9) * Math.PI * 2 + 0.3, rr = 40 + hash(i, 8, 208) * 8, h = 6 + hash(i, 9, 209) * 12, w = 2.5 + hash(i, 10, 210) * 2;
  const x = MAP_W / 2 + Math.cos(a) * rr, z = MAP_H / 2 + Math.sin(a) * rr * 0.8;
  at(x, z, a);
  put('toon', 'box', '#2a2060', 0, h / 2 - 0.7, 0, w, h, w);
  for (let k = 1; k < h - 1; k += 1.6) put('glow', 'box', k % 3.2 < 1.6 ? '#c8ff2e' : '#ffe56a', 0, k, 0, w + 0.06, 0.18, w + 0.06);
  put('glow', 'cyl', '#c8ff2e', 0, h - 0.4, 0, 0.12, 1.4, 0.12);
}
// fenced plots: posts and rails, with brick gate pillars topped by lamps; crops inside
(A.fenceRects || []).forEach(([x1, y1, x2, y2, side]) => {
  const g0 = gateAt(x1, x2), X0 = x1 + 0.1, X1 = x2 + 0.9, Z0 = y1 + 0.1, Z1 = y2 + 0.9, gap = [g0, g0 + 3];
  at(0, 0);
  const run = (ax, az, bx, bz, cut) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len)), along = az === bz;
    const inGap = (x) => cut && x > cut[0] + 0.05 && x < cut[1] - 0.05;
    for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; if (!inGap(x)) put('toon', 'box', '#8a5632', x, 0.45, z, 0.13, 0.9, 0.13); }
    for (let i = 0; i < n; i++) {
      const x = ax + ((bx - ax) * (i + 0.5)) / n, z = az + ((bz - az) * (i + 0.5)) / n;
      if (!inGap(x)) for (const y of [0.34, 0.66]) put('toon', 'box', '#b87a48', x, y, z, along ? len / n : 0.07, 0.08, along ? 0.07 : len / n);
    }
  };
  run(X0, Z0, X1, Z0, side === 'n' ? gap : null); run(X0, Z1, X1, Z1, side === 's' ? gap : null);
  run(X0, Z0, X0, Z1); run(X1, Z0, X1, Z1);
  const gz = side === 'n' ? Z0 : Z1;
  for (const x of gap) {
    put('toon', 'box', '#c87848', x, 0.6, gz, 0.34, 1.2, 0.34);
    put('toon', 'box', '#8e8a9a', x, 1.24, gz, 0.4, 0.08, 0.4);
    put('glow', 'sph', '#ffe08a', x, 1.38, gz, 0.08);
  }
});
(A.plots || []).forEach(([x1, y1, x2, y2, type]) => {
  if (type === 'dirt' || type === 'player' || type === 'crops') return; // player plots grow what their owners plant; decor crops are drawn with the crop models (farm section)
  at(0, 0);
  for (let z = y1 + 1.5; z < y2 + 0.6; z += 1) for (let x = x1 + 1; x < x2 + 0.6; x += 0.7) {
    const r = hash(Math.round(x * 10), Math.round(z * 10), 401);
    if (placed.some((o) => x > o.tx - 0.5 && x < o.tx + o.w + 0.5 && z > o.ty - 0.5 && z < o.ty + o.h + 1)) continue;
    if (type === 'wheat' || (type === 'mega' && x > (x1 + x2) / 2 + 1)) put('toon', 'cone', r > 0.5 ? '#e8c860' : '#d8b048', x, 0.28, z - 0.25, 0.09, 0.56 + r * 0.2, 0.09);
    else if (r > 0.82) put('toon', 'sph', '#ff8a2a', x, 0.14, z - 0.25, 0.2, 0.15, 0.2);
    else put('toon', 'sph', r > 0.4 ? '#3fae3a' : '#2f9a34', x, 0.12, z - 0.25, 0.17, 0.13, 0.17);
  }
});
flushBatch();

const [HX, HZ] = A.harbour || [0, 0]; // where the docks sit on a stitched map
// harbour: moored ships bob; three boats sail back and forth (one in the bay, two beyond the edge)
if (A.sailing) {
  [['sloop', 3, 2, 34, 34.8, 0, 0.13, 9], ['pirate_ship', 6, 4, 24, 44, -0.7, 0.05, 36], ['rowboat', 2, 1, 24, 49, -0.7, 0.16, 28]].forEach(([key, w, h, x, z, y, speed, amp], i) =>
    boats.push({ g: buildGroup(() => BUILD[key](0, w, h)), x: x + HX, y, z: z + HZ, ph: i * 2.1, sail: { speed, amp } }));
  // your own sloop, moored at the end of the west pier: walk up and press F to set sail
  boats.push({ g: buildGroup(() => BUILD.sloop(0, 3, 2)), x: 20.5 + HX, y: 0, z: 33.6 + HZ, ph: 0.7, mine: true });
}
// a portal back to Sendy's Universe (the Avenues' middle crossing), with its little sprout beside it
const PORTAL = A.portal ? { ...A.portal, ring: makePortal(), sprout: makeSprout() } : null;
if (PORTAL) {
  PORTAL.ring.position.set(PORTAL.x, 0, PORTAL.y);
  PORTAL.sprout.position.set(PORTAL.x + 1.7, 0, PORTAL.y + 0.3);
  PORTAL.sprout.rotation.y = -0.35; // turned a little toward you as you walk up from the gate
  scene.add(PORTAL.ring, PORTAL.sprout);
  gates.push({ x: PORTAL.x, z: PORTAL.y, y: 3.2, name: `${PORTAL.name} portal`, hint: 'Press E to try it' });
}
const SAFE = A.safe ? { ...A.safe, camp: makeSafeCamp(A.safe.r) } : null;
if (SAFE) { SAFE.camp.position.set(SAFE.x, 0, SAFE.y); scene.add(SAFE.camp); }
// inside the camp ring (pad > 0 keeps things a little further out)
const inSafe = (x, z, pad = 0) => !!SAFE && Math.hypot(x - SAFE.x, z - SAFE.y) < SAFE.r + pad;
const BOARD_AT = A.sailing ? { x: 20.5 + HX, z: 31.4 + HZ } : null;
// shop counters (buildings named in shops.js) and the crafting table: stand in front and press F
const shopSpots = placed.filter((o) => o.name && SHOPS[o.name]).map((o) => {
  const d = o.h / 2 + 0.7, ry = o.ry || 0;
  return { name: o.name, x: o.tx + o.w / 2 + Math.sin(ry) * d, z: o.ty + o.h / 2 + Math.cos(ry) * d };
});
const craftAt = placed.filter((o) => o.key === 'craft_table').map((o) => ({ x: o.tx + o.w / 2, z: o.ty + o.h + 0.6 }))[0];
let action = null;
function currentAction() {
  const land = LANDSYS && LANDSYS.action && LANDSYS.action(); // the Sendlands' anchors, sites and givers (../citadel/index.js)
  if (land) return land;
  if (PORTAL && Math.hypot(P.x - PORTAL.x, P.z - PORTAL.y) < 2) return { text: `Press E to go through the portal to ${PORTAL.name}`, btn: '\u{1F300} Portal', run: () => REALM.go(PORTAL.href) };
  const fa = farmAction();
  if (fa) return fa;
  for (const l of LADDERS) if (Math.hypot(P.x - (l.x + 0.5), P.z - (l.y + 0.5)) < 1.7) {
    const verb = l.dir === 'down' ? 'Climb down' : 'Climb up';
    return { text: `${l.dir === 'down' ? '\u25BC' : '\u25B2'} Press E to ${verb.toLowerCase()} \u00B7 to ${l.floor.code} ${l.floor.name}`, btn: `${l.dir === 'down' ? '\u25BC' : '\u25B2'} ${verb}`,
      run: () => goTo(`/realm/world3d/?area=${l.to}&from=${AREA}`) };
  }
  for (const h of HATCHES) if (Math.hypot(P.x - (h.x + 0.5), P.z - (h.y + 0.5)) < 1.7) return { text: '\u25BC Press E to climb down the hatch \u00B7 Fossil Dig', btn: '\u26CF Dig', run: openDig };
  if (BOARD_AT && Math.hypot(P.x - BOARD_AT.x, P.z - BOARD_AT.z) < 2) return { text: 'Press E to set sail', btn: '⛵ Set sail', run: setSail };
  for (const s of shopSpots) if (Math.hypot(P.x - s.x, P.z - s.z) < 2.4) return { text: `Press E to shop at ${s.name}`, btn: '\u{1F6D2} Shop', run: () => openShop(s.name) };
  if (craftAt && Math.hypot(P.x - craftAt.x, P.z - craftAt.z) < 2.3) return { text: 'Press E to use the crafting table', btn: '\u{1F528} Craft', run: openCraft };
  return null;
}
function setSail() {
  if (!BOARD_AT || leaving || Math.hypot(P.x - BOARD_AT.x, P.z - BOARD_AT.z) > 2) return;
  leaving = true;
  $('fade').style.opacity = 1;
  setTimeout(() => REALM.go('/realm/sea3d/?from=docks'), 450);
}
boats.forEach((b) => { b.g.position.set(b.x, b.y, b.z); scene.add(b.g); });

// fish: some leap out of the water with a splash; schools glide under the surface
const fishJumps = [], schools = [], splashes = [];
const FISH_BODY = new THREE.SphereGeometry(1, 12, 8), FISH_TAIL = new THREE.ConeGeometry(1, 1, 4), RING = new THREE.TorusGeometry(1, 0.08, 6, 24);
const isOpenWater = (x, z) => waterAt(x * T, z * T) >= 0 && waterAt((x + 0.8) * T, z * T) >= 0 && waterAt((x - 0.8) * T, z * T) >= 0 && waterAt(x * T, (z + 0.8) * T) >= 0 && waterAt(x * T, (z - 0.8) * T) >= 0
  && !boats.some((b) => !b.sail && Math.hypot(b.x - x, b.z - z) < 3.5);
function waterSpot(seed) {
  for (let i = 0; i < 200; i++) {
    const x = 2 + Math.random() * (MAP_W - 4), z = 2 + Math.random() * (MAP_H - 4);
    if (isOpenWater(x, z)) return [x, z];
  }
  return null;
}
function makeFish(color, s) {
  const g = new THREE.Group(), m = toon({ color });
  const body = new THREE.Mesh(FISH_BODY, m);
  body.scale.set(0.07 * s, 0.1 * s, 0.22 * s);
  const tail = new THREE.Mesh(FISH_TAIL, m);
  tail.scale.set(0.11 * s, 0.14 * s, 0.03 * s);
  tail.rotation.x = Math.PI / 2;
  tail.position.z = -0.25 * s;
  g.add(body, tail);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}
function splash(x, z) {
  const ring = new THREE.Mesh(RING, new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true }));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(x, 0.03, z);
  ring.scale.setScalar(0.1);
  scene.add(ring);
  splashes.push({ m: ring, age: 0 });
  burst(x, 0.1, z, '#d8f6ff', 6);
}
if (A.fish) {
  ['#ff9a4a', '#c8d4e8', '#ffcf3a'].forEach((c, i) => {
    const f = makeFish(c, 1.4);
    f.visible = false;
    scene.add(f);
    fishJumps.push({ g: f, t: -1 - i * 1.3 });
  });
  const shadowMat = new THREE.MeshBasicMaterial({ color: '#0e2a5a', transparent: true, opacity: 0.45, depthWrite: false });
  for (let k = 0; k < 4; k++) {
    const c = waterSpot();
    if (!c) continue;
    const fish = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(FISH_BODY, shadowMat);
      m.scale.set(0.08, 0.01, 0.22);
      scene.add(m);
      fish.push(m);
    }
    schools.push({ cx: c[0], cz: c[1], r: 1.2 + Math.random() * 1.2, speed: (0.35 + Math.random() * 0.3) * (k % 2 ? 1 : -1), fish });
  }
}

// clouds drifting high above (day only), rotated slowly as one group
const clouds = new THREE.Group(), cloudMat = toon({ color: '#ffffff', emissive: '#c8dcf0', emissiveIntensity: 0.35 });
if (DAY && !A.land) { // the Sendlands draw their own, one mesh (citadel/weather.js)
  clouds.position.set(MAP_W / 2, 0, MAP_H / 2);
  const N = MAP_W > 64 ? 40 : 18;
  for (let i = 0; i < N; i++) {
    const R = Math.hypot(MAP_W, MAP_H) / 2, a = (i / N) * Math.PI * 2 + hash(i, 1, 501), rr = R * 0.5 + hash(i, 2, 502) * R * 1.2, y = 22 + hash(i, 3, 503) * 16, s = 2.2 + hash(i, 4, 504) * 2.5;
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(GEO.sph, cloudMat);
      m.position.set(Math.cos(a) * rr + (k - 2) * s * 0.75, y + Math.sin(k * 1.7) * s * 0.25, Math.sin(a) * rr + Math.cos(k * 2.3) * s * 0.4);
      m.scale.set(s * (k === 2 ? 1.2 : 0.85), s * (k === 2 ? 0.8 : 0.6), s * 0.8);
      clouds.add(m);
    }
  }
  scene.add(clouds);
}

/* ---------- day/night: follows real UTC time; ?hour=0..24 pins it for testing ----------
   Keyframes blend the sky gradient, fog, ambient and sun light, star field and bloom. The one
   directional light is the sun by day and the moon by night, so both cast shadows. */
const OUTDOOR = DAY && !UNDER && !INDOOR;
const HOUR_PIN = new URLSearchParams(location.search).get('hour');
const gameHour = () => {
  if (HOUR_PIN !== null && HOUR_PIN !== '') return ((+HOUR_PIN % 24) + 24) % 24;
  const d = new Date();
  return d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
};
// hour, sky top, horizon, fog, ambient sky, ambient ground, ambient k, light colour, light k, stars, bloom, sea:
// Sendy's Universe's sky (js/meta/daynight.js): a synthwave night, pink dawns and dusks, a lilac-blue day
const SKY_KEYS = [
  [0, '#05030f', '#250a3c', '#170828', '#6d64c8', '#22143a', 0.52, '#a6b6ff', 0.55, 1, 0.55, '#1a0d3a'],
  [5, '#0a0624', '#45135a', '#2a0f44', '#8a7ae0', '#2a1a40', 0.66, '#b4b8ff', 0.5, 0.85, 0.5, '#20124a'],
  [6.5, '#2c2c7e', '#ff6f9c', '#9a4f88', '#ffb4d6', '#4a2a52', 1.0, '#ff9a5e', 1.3, 0.05, 0.3, '#5a4a9a'],
  [8, '#2f5ce6', '#c4c8ff', '#aeb2e8', '#e2eaff', '#6a5a80', 1.2, '#fff1de', 1.9, 0, 0.2, '#3f6ad8'],
  [16.5, '#2f5ce6', '#c4c8ff', '#aeb2e8', '#e2eaff', '#6a5a80', 1.25, '#fff1de', 2.0, 0, 0.2, '#3f6ad8'],
  [18.5, '#2c2c7e', '#ff6f9c', '#9a4f88', '#ffb4d6', '#4a2a52', 0.9, '#ff9a5e', 1.15, 0.1, 0.32, '#4a3a8a'],
  [20, '#1c1150', '#9a2f72', '#5a1d60', '#c88ad8', '#3a2048', 0.6, '#b4b8ff', 0.5, 0.8, 0.5, '#1c1a5a'],
  [24, '#05030f', '#250a3c', '#170828', '#6d64c8', '#22143a', 0.52, '#a6b6ff', 0.55, 1, 0.55, '#1a0d3a'],
];
const sky = { canvas: canvasOf(4, 256), hour: -1, night: 0, dir: new THREE.Vector3(-0.47, 0.88, 0.35) };
sky.tex = new THREE.CanvasTexture(sky.canvas);
sky.tex.colorSpace = THREE.SRGBColorSpace;
const stars = (() => {
  const pos = [];
  for (let i = 0; i < 900; i++) {
    const a = hash(i, 1, 701) * Math.PI * 2, y = 0.08 + hash(i, 2, 702) * 0.92, r = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * r * 300, y * 300, Math.sin(a) * r * 300);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
})();
const moon = new THREE.Mesh(new THREE.SphereGeometry(7, 20, 14), new THREE.MeshBasicMaterial({ color: '#f4f0d8', fog: false, transparent: true }));
const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(9, 20, 14), new THREE.MeshBasicMaterial({ color: '#fff4c8', fog: false, transparent: true }));
if (OUTDOOR) { scene.background = sky.tex; scene.add(stars, moon, sunDisc); }
const C1 = new THREE.Color(), C2 = new THREE.Color();
const lerpHex = (a, b, t, out) => out.set(a).lerp(C2.set(b), t);
function updateSky() {
  if (!OUTDOOR) return;
  const h = gameHour();
  let i = 0;
  while (i < SKY_KEYS.length - 2 && h >= SKY_KEYS[i + 1][0]) i++;
  const A0 = SKY_KEYS[i], B0 = SKY_KEYS[i + 1], t = clamp((h - A0[0]) / (B0[0] - A0[0]), 0, 1);
  const num = (k) => A0[k] + (B0[k] - A0[k]) * t;
  if (Math.abs(h - sky.hour) > 0.01) { // repaint the sky gradient about every 36 s of real time
    sky.hour = h;
    const x = sky.canvas.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
    const top = '#' + lerpHex(A0[1], B0[1], t, C1).getHexString(), hor = '#' + lerpHex(A0[2], B0[2], t, C1).getHexString();
    g.addColorStop(0, top); g.addColorStop(0.55, '#' + new THREE.Color(top).lerp(C2.set(hor), 0.55).getHexString()); g.addColorStop(1, hor);
    x.fillStyle = g; x.fillRect(0, 0, 4, 256);
    sky.tex.needsUpdate = true;
  }
  lerpHex(A0[3], B0[3], t, scene.fog.color);
  lerpHex(A0[4], B0[4], t, hemi.color);
  lerpHex(A0[5], B0[5], t, hemi.groundColor);
  hemi.intensity = num(6);
  lerpHex(A0[7], B0[7], t, sun.color);
  sun.intensity = num(8);
  sky.night = num(9);
  stars.material.opacity = sky.night;
  stars.visible = sky.night > 0.02;
  bloom.strength = num(10);
  lerpHex(A0[11], B0[11], t, seaMat.color);
  cloudMat.color.setScalar(1 - sky.night * 0.65);
  cloudMat.emissiveIntensity = 0.35 * (1 - sky.night);
  // the sun rises in the east (+x) at 6:00 and sets in the west at 18:00; the moon is opposite
  const a = ((h - 6) / 12) * Math.PI, up = Math.sin(a) > 0;
  sky.dir.set(Math.cos(a), Math.abs(Math.sin(a)), 0.35).normalize();
  if (!up) sky.dir.x = -sky.dir.x;
  sunDisc.visible = up; moon.visible = !up;
  (up ? sunDisc : moon).position.copy(camera.position).addScaledVector(sky.dir, 280);
  stars.position.copy(camera.position);
}

await LOAD.step('Growing the grass', 78);
/* ---------- grass: instanced blades that sway and part around the player ---------- */
const U = { time: { value: 0 }, player: { value: new THREE.Vector3() } };
const GRASS = []; // every grass mesh and its count: the auto lag handler draws a share of each (applyLook)
function grassMesh(spots, height, width, baseCol, tipCol) {
  // shuffled (by a fixed hash), so that drawing only the first part of them thins the whole field evenly
  spots = spots.slice();
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(hash(i, 7, 331) * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const g = new THREE.BufferGeometry(), w = width;
  const pts = [[-w, 0], [w, 0], [-w * 0.7, 0.4], [w * 0.7, 0.4], [-w * 0.35, 0.75], [w * 0.35, 0.75], [0, 1]];
  const pos = [], col = [], nrm = [], b = new THREE.Color(baseCol), t = new THREE.Color(tipCol);
  for (const [x, y] of pts) { pos.push(x, y * height, 0); nrm.push(0, 1, 0); const c = b.clone().lerp(t, Math.pow(y, 0.8)); col.push(c.r, c.g, c.b); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  // Unlit: double-sided blades would otherwise turn dark on their back faces.
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = U.time;
    shader.uniforms.uPlayer = U.player;
    shader.vertexShader = 'uniform float uTime;\nuniform vec3 uPlayer;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 local = instanceMatrix * vec4(transformed, 1.0);
      vec2 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
      vec4 wp = modelMatrix * local;
      float h = clamp(position.y / ${height.toFixed(3)}, 0.0, 1.0), h2 = h * h;
      float wind = sin(uTime * 1.7 + root.x * 0.55 + root.y * 0.35) * 0.12 + sin(uTime * 3.1 + root.x * 1.7 - root.y) * 0.04;
      wp.x += wind * h2; wp.z += wind * 0.6 * h2;
      vec2 away = root - uPlayer.xz;
      float push = (1.0 - smoothstep(0.0, 0.9, length(away))) * h;
      wp.xz += normalize(away + 0.0001) * push * 0.4;
      wp.y -= push * 0.25;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  const inst = new THREE.InstancedMesh(g, mat, spots.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  spots.forEach(([x, z, k], i) => {
    const r = hash(i, Math.floor(x * 7), 301), r2 = hash(i, Math.floor(z * 7), 302);
    m.compose(p.set(x, 0, z), q.setFromEuler(e.set((r - 0.5) * 0.3, r2 * Math.PI * 2, (r2 - 0.5) * 0.3)), s.set(1, (0.7 + r * 0.6) * (k || 1), 1));
    inst.setMatrixAt(i, m);
    inst.setColorAt(i, c.setScalar(0.85 + r2 * 0.3));
  });
  inst.receiveShadow = true;
  inst.frustumCulled = false;
  scene.add(inst);
  GRASS.push({ mesh: inst, n: spots.length });
}
{
  const green = [], dry = [];
  for (let cy = 0; cy < MAP_H; cy++) for (let cx = 0; cx < MAP_W; cx++) {
    const type = tallType(cx, cy);
    if (!type || blocked[cy][cx] || touchesPath(cx, cy, 0.25)) continue;
    for (let i = 0; i < (PHONE ? 10 : 24); i++) (type === 'd' ? dry : green).push([cx + hash(cx * 31 + i, cy, 311), cy + hash(cx, cy * 31 + i, 312)]);
  }
  if (green.length) grassMesh(green, 0.65, 0.06, '#2a8a22', '#d8ff4a');
  if (dry.length) grassMesh(dry, 0.6, 0.06, '#9a7a2a', '#ffe08a');
  // loose tufts scattered over open grass
  for (let n = 0, tries = 0; n < (CAVE || INDOOR || PIT || A.land ? 0 : 420) && tries < 6000; tries++) {
    const x = hash(tries, 1, 321) * MAP_W, z = hash(tries, 2, 322) * MAP_H, cx = Math.floor(x), cy = Math.floor(z);
    if (blocked[cy][cx] || tallType(cx, cy) || pathEdge(x * T, z * T) < 0.25 || waterAt(x * T, z * T) >= 0 || (A.beach && A.beach(x, z)) || gridKind(x, z) || plotAt(x, z)) continue;
    for (let i = 0; i < 4; i++) tuftSpots.push([x + (hash(n, i, 323) - 0.5) * 0.18, z + (hash(n, i, 324) - 0.5) * 0.18, 1]);
    n++;
  }
  grassMesh(tuftSpots, 0.45, 0.045, '#1f7a24', '#3aa83a');
}

await LOAD.step('Waking the townsfolk', 86);
/* ---------- characters ---------- */
// The player's hero, a Sendling (lib/sendy3d.js) dressed from its look: the on-chain hero for a signed-in
// Send ID that has one, else the one this device keeps (realm.js REALM.character).
const DEFAULT_CHAR = { skin: 1, hc: 0, hs: 'short', equipment: {} };
let charData = REALM.character();
if (charData && charData.equipment) {
  const e = charData.equipment;
  if (e.weapon) { e.rhand = e.rhand || e.weapon; delete e.weapon; }
  if (e.hands) { e.rhand = e.rhand || e.hands; delete e.hands; }
  for (const k of Object.keys(e)) if (!e[k] || !REALM.canWear(e[k])) delete e[k]; // only gear this hero may wear
}
const HERO_H = 1.55; // head-top height, for name tags
function makeHero(look) {
  const h = makeSendlingHero(look);
  scene.add(h.root);
  return h;
}
// the HUD's portrait: the hero itself, drawn once it is dressed
const showPortrait = (h) => heroPortrait(h, renderer).then((url) => { if (url) document.querySelector('.avatar').style.background = `url(${url}) center / cover no-repeat, radial-gradient(circle at 35% 30%, #d8ff5a, #7ac400)`; });
// Townsfolk are Sendy's NPCs, by name; anyone else is a Sendling in their kit
const TOWNSFOLK = { 'Ser Knight': 'bull', Mira: 'shibe', 'Old Fenn': 'wizard', Pip: 'raccoon', Wren: 'ribbit', Tilda: 'upbot', 'Farmer Bo': 'rooster', Kit: 'sendy' };
function makeTownsfolk(name, look) {
  if (!TOWNSFOLK[name]) return makeHero(look);
  const n = makeSendyNpc(TOWNSFOLK[name]);
  scene.add(n.root);
  return n;
}

// Monsters: each gets its own materials so a hit can flash just that one.
function makeMonster(type) {
  if (MONSTERS[type].human) { // a person: the same rig the players use, in arena kit (the Shadow Self: in yours)
    const h = makeHero(MONSTERS[type].mirror ? (charData || DEFAULT_CHAR) : { skin: 2, hc: 1, hs: 'short', equipment: { head: 'iron_helm', body: 'steel_armor', rhand: 'iron_sword', lhand: 'inferno_staff', feet: 'iron_greaves' } });
    return { g: h.root, body: h.root, mats: [], base: [], hero: h, human: true };
  }
  // a creature: one of Sendy's Glitches (lib/sendy3d.js); the Crystal Golem keeps its slam's warning ring
  const P = makeGlitch(MONSTERS[type].glitch || type); // the Sendlands' monsters bring their own model, height and tint
  if (type === 'golem_crystal') {
    // the slam's warning: a ring on the floor that fills in before the fists come down
    P.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: '#ff4a4a', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    P.ring.rotation.x = -Math.PI / 2;
    P.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: '#ff4a4a', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    P.disc.rotation.x = -Math.PI / 2;
    scene.add(P.ring, P.disc);
  }
  scene.add(P.g);
  return P;
}

/* ---------- DOM overlays anchored to the world ---------- */
const labelsEl = document.getElementById('labels');
const PV = new THREE.Vector3();
function toScreen(x, y, z) {
  PV.set(x, y, z).project(camera);
  return PV.z < 1 && Math.abs(PV.x) < 1.2 && Math.abs(PV.y) < 1.2 ? [(PV.x + 1) / 2 * innerWidth, (1 - PV.y) / 2 * innerHeight] : null;
}
const floats = [];
function floatText(x, y, z, msg, color, cls) {
  const el = document.createElement('div');
  el.className = cls ? `float ${cls}` : 'float';
  el.textContent = msg;
  el.style.color = color;
  labelsEl.appendChild(el);
  floats.push({ el, x, y, z, age: 0 });
}
gates.forEach((g) => {
  g.el = document.createElement('div');
  g.el.className = 'tag gate';
  g.el.innerHTML = `${g.name}<small>${g.hint || "Walk through to travel"}</small>`;
  labelsEl.appendChild(g.el);
});
signs.forEach((s) => {
  s.el = document.createElement('div');
  s.el.className = TOWN ? 'tag sign wood' : 'tag sign';
  s.el.textContent = s.name;
  labelsEl.appendChild(s.el);
});

/* ---------- game state ---------- */
const from = REALM.here.from; // the door you came in by (history.state)
const spawnAt = A.arrive[from] || (!from && A.arrive.respawn) || START; // a fresh start begins in the town square, by the fountain
// Camera views (C or the camera button): drag / scroll still fine-tune any of them; the pick is remembered.
const CAM_MODES = [
  { name: 'Chase', dist: 6, pitch: 0.34, follow: true },
  { name: 'High', dist: 9, pitch: 0.7, follow: true },
  { name: 'Top-down', dist: 14, pitch: 1.22, follow: false },
];
let camMode = 0;
try { camMode = Math.min(CAM_MODES.length - 1, Math.max(0, +localStorage.getItem('realm_cam') || 0)); } catch (e) {}
let camYaw = 0, camPitch = CAM_MODES[camMode].pitch, camDist = CAM_MODES[camMode].dist, camPitchT = camPitch, camDistT = camDist;
let fov = 58, shake = 0, lastDrag = -1e9;
// First person (V): the camera sits at the hero's eyes and everything aims where you look.
/* Three views, cycled with V: third person (a free camera you turn yourself), over the shoulder
   (the camera locked behind you, off your right shoulder, aimed with the mouse like a shooter),
   and first person. The last two are the "crosshair views": you face, and shoot, where the
   camera looks. The choice is stored under the old first-person key: '1' first, 'shoulder'. */
let firstPerson = false, shoulder = false, fpPitch = 0, camGround = 0;
try { const v = localStorage.getItem('realm_fp'); firstPerson = v === '1'; shoulder = v === 'shoulder'; } catch (e) {}
const mouseLook = () => firstPerson || shoulder;
// Controls (the button): Classic is the original set; Laptop is Minecraft-style for a trackpad —
// WASD and the arrows walk, and after one click the mouse or trackpad steers the camera in every view.
let laptop = false;
try { laptop = localStorage.getItem('realm_ctrl') === 'laptop'; } catch (e) {}
const viewName = () => (firstPerson ? 'first' : shoulder ? 'shoulder' : 'third');
const exitLock = () => { if (document.pointerLockElement) document.exitPointerLock(); };
// Laptop controls: grab the mouse so it steers the view like the arrow keys. Browsers allow this
// only from a key press or click, so any game key (or a click) grabs it; Esc lets it go.
const grabMouse = () => {
  if (!laptop || document.pointerLockElement || modal || chatOpen || (building && !mouseLook())) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
};
function setView(v) {
  firstPerson = v === 'first';
  shoulder = v === 'shoulder';
  fpPitch = 0;
  try { localStorage.setItem('realm_fp', firstPerson ? '1' : shoulder ? 'shoulder' : '0'); } catch (e) {}
  if (!mouseLook() && !laptop) exitLock();
  toast(shoulder ? 'Over the shoulder: click to aim with the mouse (V for first person)'
    : firstPerson ? 'First person (V for third person)' : `Third person: ${CAM_MODES[camMode].name} (V for over the shoulder)`);
}
const cycleView = () => setView(shoulder ? 'first' : firstPerson ? 'third' : 'shoulder');
const setFirstPerson = (on) => setView(on ? 'first' : 'third');
if (INDOOR) { camDist = camDistT = 7.5; camPitch = camPitchT = 0.95; }
if (STANDS) { camDist = camDistT = 11; camPitch = camPitchT = 0.62; } // looking down at the sand
let hero = makeHero(charData || DEFAULT_CHAR);
showPortrait(hero);
const P = { x: spawnAt.x + 0.5, z: spawnAt.y + 0.75, y: 0, vy: 0, vx: 0, vz: 0, heading: Math.PI, phase: 0, atk: -1, atkL: -1, grounded: 0 };
// The Sendlands' art (realm/citadel/art.js): the ground near you, the Citadel, the regions' props and sites, streamed in chunks
let ART = null;
if (A.land) { await LOAD.step('Raising the Sendlands', 88); ART = await (await import('../citadel/art.js')).startArt({ scene, camera, renderer, PHONE, A, P, hemi, sun, bloom, labelsEl, toScreen }); }
if (A.arrive[from]) { // arriving through a gate: face into the map, not back at the gate
  P.heading = Math.atan2(MAP_W / 2 - P.x, MAP_H / 2 - P.z);
  camYaw = P.heading + Math.PI;
}
// Townsfolk: one of Sendy's NPCs each, a name tag, and a line they say when you come close.
const npcs = (A.npcs || []).map(([name, sub, x, z, look, line]) => {
  const el = document.createElement('div');
  el.className = 'tag';
  el.innerHTML = `${name}<small></small>`;
  labelsEl.appendChild(el);
  return { name, sub, line, x, z, el, small: el.querySelector('small'), hero: makeTownsfolk(name, look), heading: 0 };
});
let nitro = 1, nitroLock = false, fainted = false, leaving = false;

// HP / ATK / DEF / MAG come from the character's class and gear (or a base kit plus gear without one).
// An on-chain hero's are the diamond's (realmStatsOf) while it wears what the chain says it wears.
const sameOutfit = (a, b) => GAME.SLOTS.every((k) => ((a && a[k]) || null) === ((b && b[k]) || null));
function computeStats3d() {
  const c = charData, eq = Object.assign({}, (c || DEFAULT_CHAR).equipment || {});
  if (REALM.chainHero() && ME.stats && ME.stats.hp > 0 && sameOutfit(eq, ME.loadout)) return { hp: ME.stats.hp | 0, atk: ME.stats.atk | 0, def: ME.stats.def | 0, mag: ME.stats.mag | 0 };
  if (c && typeof GAME !== 'undefined' && GAME.BASE[c.cls]) { const s = GAME.computeStats(c.cls, GAME.migrateEquipment(eq)); return { hp: s.hp, atk: s.atk, def: s.def, mag: s.mag }; }
  const s = { hp: 100, atk: 10, def: 4, mag: 2 };
  Object.values(eq).forEach((id) => { const it = typeof GAME !== 'undefined' && GAME.ITEMS[id]; if (it) for (const k in s) s[k] += it.stats[k] || 0; });
  return s;
}
const stats = computeStats3d();
let hp = stats.hp, inv = 0, attackCd = 0, attackCdL = 0, pkb = { x: 0, z: 0, t: 0 };
let safeUntil = 0; // arena: no damage until then (spawn shield)
if (STANDS) { // you came to watch: look down into the pit, not back out at the gate
  P.heading = Math.atan2(ARENA_X - P.x, ARENA_Z - P.z);
  camYaw = P.heading + Math.PI;
}
if (ARENA) {
  const [x, z] = ARENA_PADS[Math.floor(Math.random() * ARENA_PADS.length)];
  P.x = x; P.z = z; P.heading = Math.atan2(ARENA_X - x, ARENA_Z - z); camYaw = P.heading + Math.PI;
  safeUntil = performance.now() + 2000; inv = 2; // blink while shielded
}
// xp, kills, coins and the bag (potions, seeds, crops, blocks). This device keeps a copy; a signed-in
// player's newest is the server's unless this device played in the last ten minutes.
let field = REALM.load('field');
if (SIGNED && ME.save && !(field && field.at && Date.now() - field.at < 600000)) {
  const sv = ME.save;
  field = { xp: (sv.field && sv.field.xp) || 0, kills: (sv.field && sv.field.kills) || 0, coins: (sv.field && sv.field.coins) || 0, bag: sv.bag || {} };
}
field = Object.assign({ xp: 0, kills: 0, coins: 0 }, field);
if (field.gold !== undefined) { field.coins = (field.coins || 0) + (field.gold | 0); delete field.gold; }
if (!field.bag || typeof field.bag !== 'object') field.bag = {};
// materials are the server's for a signed-in player (its loot), so the bag holds them only for a guest
const isMaterial = (id) => !!LOOT[id];
if (SIGNED) for (const k of Object.keys(field.bag)) if (isMaterial(k)) delete field.bag[k];
let matLoot = SIGNED ? { ...ME.loot } : null; // the loot shown in the bag (server-kept, not yet on-chain)
let latestLoot = matLoot;
const matCount = (id) => (SIGNED ? matLoot[id] || 0 : field.bag[id] || 0);
let myFarm = null; // your leased plot's farm (the farming section fills it in)
// the save the server keeps: v1 { area, x, z, field, bag, farm, prefs }
const buildSave = () => ({ v: 1, area: AREA || 'fields', x: +P.x.toFixed(1), z: +P.z.toFixed(1), field: { xp: field.xp, kills: field.kills, coins: field.coins },
  bag: Object.fromEntries(Object.entries(field.bag).filter(([k, n]) => n > 0 && !isMaterial(k))), farm: typeof myFarm !== 'undefined' ? myFarm : null, prefs: {} });
const saveField = () => { field.at = Date.now(); REALM.store('field', field); if (SIGNED) REALM.save(buildSave()); };

// player hitbox: 0.56 x 0.4 tiles at the feet, checked against the tile grid
function free(x, z) {
  return [[-0.28, -0.2], [0.28, -0.2], [-0.28, 0.2], [0.28, 0.2]].every(([ox, oz]) => {
    const cx = Math.floor(x + ox), cy = Math.floor(z + oz);
    return cx >= 0 && cy >= 0 && cx < MAP_W && cy < MAP_H && !blocked[cy][cx];
  }) && circles.every(([cx, cz, r]) => Math.hypot(x - cx, z - cz) > r + 0.28) && !solidAt(x, z, P.y);
}

/* ---------- monsters & combat ---------- */
const monsters = [], drops = [], sparks = [];
// entry: a monster type, or { type, box } on stitched maps so each district keeps its own monsters
function spawnMonster(entry) {
  const type = entry.type || entry, [bx1, by1, bx2, by2] = entry.box || [0, 0, MAP_W, MAP_H], cfg = MONSTERS[type];
  const tall = TALL.filter(([x1, y1]) => x1 >= bx1 && y1 >= by1 && x1 < bx2 && y1 < by2);
  let tx = START.x, ty = START.y;
  if (entry.spot) [tx, ty] = entry.spot; // a giant has its own spot
  else for (let tries = 0; tries < 300; tries++) {
    if (tall.length && Math.random() < 0.7) {
      const r = tall[Math.floor(Math.random() * tall.length)];
      tx = r[0] + Math.floor(Math.random() * (r[2] - r[0] + 1));
      ty = r[1] + Math.floor(Math.random() * (r[3] - r[1] + 1));
    } else {
      tx = bx1 + 2 + Math.floor(Math.random() * (bx2 - bx1 - 4));
      ty = by1 + 3 + Math.floor(Math.random() * (by2 - by1 - 6));
    }
    if (blocked[ty][tx] || Math.hypot(tx - P.x, ty - P.z) < 8) continue;
    break;
  }
  const view = makeMonster(type), el = document.createElement('div');
  el.className = 'tag';
  el.innerHTML = `${cfg.name}<div class="thp"><i></i></div>`;
  labelsEl.appendChild(el);
  monsters.push({ type, entry, cfg, view, el, bar: el.querySelector('i'), x: tx + 0.5, z: ty + 0.75, hp: cfg.hp, vx: 0, vz: 0, t: 0, kb: 0, kbx: 0, kbz: 0, flash: 0, face: 0, seed: Math.random() * 10 });
}
function monsterFree(m, x, z) {
  if (x < 0.5 || z < 0.6 || x > MAP_W - 0.5 || z > MAP_H - 0.25) return false;
  if (inSafe(x, z, 0.35)) return false; // no monster sets foot (or wing) inside the safe camp
  if (LANDFOE && LANDFOE.forbidden(x, z)) return false; // nor inside the Citadel's walls, its gates included
  if (m.cfg.fly) return true;
  const r = m.cfg.giant ? m.cfg.size * 0.6 : m.cfg.big ? 0.56 : 0.31;
  return [[-r, 0], [r, 0], [-r, -0.25], [r, -0.25]].every(([ox, oz]) => !blocked[Math.floor(z + oz)][Math.floor(x + ox)]);
}

function cycleCam() {
  camMode = (camMode + 1) % CAM_MODES.length;
  camDistT = CAM_MODES[camMode].dist;
  camPitchT = CAM_MODES[camMode].pitch;
  try { localStorage.setItem('realm_cam', camMode); } catch (e) {}
  const t = $('toast');
  t.textContent = `Camera: ${CAM_MODES[camMode].name}`;
  t.hidden = false;
  clearTimeout(cycleCam.timer);
  cycleCam.timer = setTimeout(() => { t.hidden = true; }, 1200);
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 1200);
}
// Sprint toggle: U turns the nitro sprint on so you don't have to hold Shift. Pressing Shift
// (or U again) turns it off and you walk; that Shift press doesn't count as holding Shift.
let sprintOn = false, shiftCancel = false;
function setSprint(on) {
  if (sprintOn === on) return;
  sprintOn = on;
  toast(on ? 'Sprint on (Shift or U to walk)' : 'Walking');
}

/* ---------- shops, crafting, gear and potions ----------
   Coins buy potions, seeds, blocks and plot buildings. Gear is never sold for coins: commons are
   free for every hero (wear them from any shop or the Armoury), anything rarer is held on-chain,
   bought for SEND or crafted at the Realm Gate (REALM.GATE). Potion recipes stay off-chain
   (coins + materials; a signed-in player's materials are spent on the server, REALM.spend). */
let CAT = { item: {}, ids: {}, recipes: [], materials: [] };
REALM.catalogue().then((c) => { CAT = c; if (modal && modal.kind !== 'fossil') renderModal(); });
const ITEM = (id) => (typeof GAME !== 'undefined' && GAME.ITEMS[id]) || null;
const nameOf = (id) => (ITEM(id) || CONSUMABLES[id] || LOOT[id] || FARM_ITEMS[id] || { name: id }).name;
const equippedIds = () => Object.values((charData || DEFAULT_CHAR).equipment || {});
const COIN = '\u{1FA99}';
const sendPrice = (id) => (CAT.item[id] && CAT.item[id].price ? `${REALM.fmt(CAT.item[id].price)} SEND` : 'SEND');
const gateLink = (label) => `<a class="gate" href="${REALM.GATE}">${label} ↗</a>`;
function iconOf(id) {
  if (CONSUMABLES[id]) return CONSUMABLES[id].emoji;
  if (FARM_ITEMS[id]) return FARM_ITEMS[id].emoji;
  if (LOOT[id]) return LOOT[id].emoji;
  const it = ITEM(id);
  return it && pieceIcon(id) ? `<img src="${pieceIcon(id)}" alt="">` : '❓'; // its Sendy piece's icon
}
function infoOf(id) {
  const it = ITEM(id);
  if (it) {
    const r = GAME.RARITIES[it.rarity];
    return `<span style="color:${r.color === '#9a95a8' ? '#7a6a5a' : r.color}">${r.label}</span> ${GAME.SLOT_LABELS[it.slot]} &middot; ` + Object.entries(it.stats).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${GAME.STAT_LABELS[k]}`).join(' ');
  }
  if (CONSUMABLES[id]) return CONSUMABLES[id].smoke ? `Vanish for ${CONSUMABLES[id].smoke}s (N)` : `Restores ${CONSUMABLES[id].heal} HP`;
  if (FARM_ITEMS[id]) return FARM_ITEMS[id].info;
  return LOOT[id] && LOOT[id].fossil ? 'Fossil' : 'Monster drop';
}
// the Blacksmith's fossil dig: a signed-in player's finds go to the server once per dig (one dig
// every 2 minutes, 3 finds at most: POST /fossil), and the collection shows what they hold
function fossilHooks() {
  if (!SIGNED || !ME.online) return null;
  const coll = {};
  for (const [k, v] of Object.entries(LOOT)) if (v.fossil) coll[k.slice(7)] = (matLoot[k] || 0) + ((ME.held && ME.held[k]) || 0);
  return { coll, onDig: (found) => REALM.fossil(found).then((r) => { if (r && r.loot) { matLoot = latestLoot = { ...r.loot }; renderBag(); } }, (e) => toast(e.message)) };
}
let modal = null; // { kind: 'shop' | 'craft', name, tab }
const openShop = (name) => { exitLock(); modal = { kind: 'shop', name, tab: 'buy' }; toggleBag(false); renderModal(); };
const openDig = () => { exitLock(); modal = { kind: 'fossil' }; toggleBag(false); openFossilDig(() => { modal = null; }, fossilHooks()); }; // the overlay swallows keys itself
const openCraft = () => { exitLock(); modal = { kind: 'craft' }; toggleBag(false); renderModal(); };
function closeModal() { modal = null; $('shopPanel').hidden = true; }
function gearButton(id) {
  if (!REALM.canWear(id)) return gateLink('Buy for SEND');
  const eq = (charData || DEFAULT_CHAR).equipment || {};
  if (GAME.fits(ITEM(id), 'lhand') && GAME.fits(ITEM(id), 'rhand')) { // any hand item goes in either hand
    const b = (h) => (eq[h] === id ? `<button disabled data-tip="Already in this hand">${h === 'rhand' ? 'In R' : 'In L'}</button>`
      : `<button class="alt" data-tip="Hold this in that hand" data-act="equip" data-id="${id}" data-slot="${h}">Equip ${h === 'rhand' ? 'R' : 'L'}</button>`);
    return b('rhand') + b('lhand');
  }
  if (equippedIds().includes(id)) return '<button disabled data-tip="You are already wearing this">Equipped</button>';
  return `<button class="alt" data-tip="Wear this item" data-act="equip" data-id="${id}">Equip</button>`;
}
// gear rows: commons are free, rarer pieces held on-chain can be worn, the rest link to the Realm Gate
const gearNote = (id) => (REALM.isCommon(id) ? 'Free in your Armory' : REALM.canWear(id) ? 'In your wallets' : `${sendPrice(id)} at the Realm Gate`);
let shopBusy = false;
function renderModal() {
  if (!modal || modal.kind === 'fossil') return;
  if ($('shopPanel').hidden) sfx('open');
  $('shopPanel').hidden = false;
  $('shopGold').textContent = `${COIN} ${REALM.fmt(field.coins)} coins`;
  let rows = '';
  if (modal.kind === 'shop') {
    const shop = SHOPS[modal.name];
    $('shopTitle').textContent = modal.name;
    $('shopGreet').textContent = `${shop.keeper}: "${shop.greeting}"`;
    $('shopTabs').innerHTML = ['buy', 'sell'].map((t) => `<button data-tip="${t === 'buy' ? 'Show what the shop sells' : 'Show what you can sell here'}" data-tab="${t}" class="${modal.tab === t ? 'on' : ''}">${t === 'buy' ? 'Buy' : 'Sell'}</button>`).join('');
    if (modal.tab === 'buy') rows = shop.stock.map(([id, price]) => {
      const gear = !!ITEM(id);
      const btn = gear ? gearButton(id) : `<button data-tip="Buy one of these" data-act="buy" data-id="${id}" data-price="${price}" ${field.coins < price ? 'disabled' : ''}>Buy ${COIN}${price}</button>`
        + `<button class="alt" data-tip="Buy five of these at once" data-act="buy" data-id="${id}" data-price="${price * 5}" data-n="5" ${field.coins < price * 5 ? 'disabled' : ''}>x5 ${COIN}${price * 5}</button>`;
      const count = !gear && field.bag[id] ? ` (have ${field.bag[id]})` : '';
      const note = gear ? `<br><small class="gear-note">${gearNote(id)}</small>` : '';
      return `<div class="row"><div class="ico">${iconOf(id)}</div><div class="txt"><b>${nameOf(id)}${count}</b><small>${infoOf(id)}</small>${note}</div>${btn}</div>`;
    }).join('');
    else {
      const have = { ...Object.fromEntries(Object.entries(field.bag).filter(([id]) => !isMaterial(id))), ...(SIGNED ? matLoot : {}) };
      if (!SIGNED) for (const [id, n] of Object.entries(field.bag)) if (isMaterial(id)) have[id] = n;
      const items = Object.entries(have).filter(([id, n]) => n > 0 && SELL[id]);
      rows = items.length ? items.map(([id, n]) => `<div class="row"><div class="ico">${iconOf(id)}</div><div class="txt"><b>${nameOf(id)} x${n}</b><small>${COIN}${SELL[id]} each</small></div>`
        + `<button data-tip="Sell one of these" data-act="sell" data-id="${id}" data-n="1" ${shopBusy ? 'disabled' : ''}>Sell 1</button><button class="alt" data-tip="Sell every one you carry" data-act="sell" data-id="${id}" data-n="${n}" ${shopBusy ? 'disabled' : ''}>All +${COIN}${SELL[id] * n}</button></div>`).join('')
        : '<p class="shop-empty">Nothing to sell. Monster drops, crops and potions from your bag can be sold here.</p>';
    }
  } else {
    $('shopTitle').textContent = 'Crafting Table';
    $('shopGreet').textContent = 'Potions from monster drops and a few coins. Gear is forged on-chain at the Realm Gate.';
    $('shopTabs').innerHTML = '';
    const haveOf = (id) => (isMaterial(id) ? matCount(id) : field.bag[id] || 0);
    rows = RECIPES.map((r) => {
      const ok = !shopBusy && Object.entries(r.needs).every(([id, n]) => haveOf(id) >= n) && field.coins >= (r.coins || 0);
      const needs = Object.entries(r.needs).map(([id, n]) => `<span class="need ${haveOf(id) >= n ? '' : 'miss'}">${haveOf(id)}/${n} ${nameOf(id)}</span>`).join(', ')
        + (r.coins ? `, <span class="need ${field.coins >= r.coins ? '' : 'miss'}">${COIN}${r.coins}</span>` : '');
      return `<div class="row"><div class="ico">${iconOf(r.id)}</div><div class="txt"><b>${nameOf(r.id)}${r.qty > 1 ? ` x${r.qty}` : ''}</b><small>${infoOf(r.id)}</small><br><small>${needs}</small></div><button data-tip="Craft this from your materials" data-act="craft" data-id="${r.id}" ${ok ? '' : 'disabled'}>Craft</button></div>`;
    }).join('');
    // gear recipes are the diamond's (realmCraft): materials held on-chain plus a SEND fee
    const held = (id) => (SIGNED ? (ME.held && ME.held[id]) || 0 : 0);
    rows += (CAT.recipes || []).filter((r) => ITEM(r.out)).map((r) => {
      const needs = Object.entries(r.needs).map(([id, n]) => `<span class="need ${held(id) >= n ? '' : 'miss'}">${held(id)}/${n} ${nameOf(id)}</span>`).join(', ')
        + `, ${REALM.fmt(r.fee)} SEND`;
      const btn = REALM.canWear(r.out) ? gearButton(r.out) : gateLink('Craft on-chain');
      return `<div class="row"><div class="ico">${iconOf(r.out)}</div><div class="txt"><b>${nameOf(r.out)}</b><small>${infoOf(r.out)}</small><br><small>${needs} &middot; materials on-chain (bank your loot from the bag)</small></div>${btn}</div>`;
    }).join('');
  }
  $('shopList').innerHTML = rows;
}
// a signed-in player's materials are the server's: spend them there first (sell, potion recipes)
async function spendMaterials(use) {
  const mats = Object.fromEntries(Object.entries(use).filter(([id, n]) => isMaterial(id) && n > 0));
  if (!Object.keys(mats).length) return true;
  if (!SIGNED) { for (const [id, n] of Object.entries(mats)) field.bag[id] -= n; return true; }
  shopBusy = true; renderModal();
  try {
    const r = await REALM.spend(mats);
    matLoot = latestLoot = { ...(r.loot || {}) };
    return true;
  } catch (e) { toast(e.message); return false; } finally { shopBusy = false; }
}
async function shopAct(act, id, extra) {
  if (act === 'buy') {
    if (ITEM(id)) return; // gear is never sold for coins
    const price = +extra;
    if (field.coins < price) return;
    field.coins -= price;
    const n = +(shopAct.n || 1);
    field.bag[id] = (field.bag[id] || 0) + n;
    floatText(P.x, 2, P.z, `Bought ${n > 1 ? n + ' ' : ''}${nameOf(id)}`, '#ffe066');
  } else if (act === 'sell') {
    if (shopBusy || !SELL[id]) return;
    const n = Math.min(+extra, isMaterial(id) ? matCount(id) : field.bag[id] || 0);
    if (!(n > 0)) return;
    if (isMaterial(id)) { if (!(await spendMaterials({ [id]: n }))) return renderModal(); } else field.bag[id] -= n;
    field.coins += SELL[id] * n;
    floatText(P.x, 2, P.z, `+${SELL[id] * n} coins`, '#ffd34a');
  } else if (act === 'craft') {
    const r = RECIPES.find((x) => x.id === id);
    const haveOf = (k) => (isMaterial(k) ? matCount(k) : field.bag[k] || 0);
    if (shopBusy || !r || field.coins < (r.coins || 0) || !Object.entries(r.needs).every(([k, n]) => haveOf(k) >= n)) return;
    if (!(await spendMaterials(r.needs))) return renderModal();
    Object.entries(r.needs).forEach(([k, n]) => { if (!isMaterial(k)) field.bag[k] -= n; });
    field.coins -= r.coins || 0;
    field.bag[id] = (field.bag[id] || 0) + (r.qty || 1);
    floatText(P.x, 2.2, P.z, `Crafted ${nameOf(id)}!`, '#7ae0ff');
    hero.emote('happy', 1.2);
    burst(P.x, 1.2, P.z, '#7ae0ff', 14);
  } else if (act === 'equip') equip(id, extra);
  saveField();
  updateHud();
  renderBag();
  renderModal();
}
// Put on a piece this hero may wear, keep it with the character and rebuild the 3D hero. An
// on-chain hero's outfit goes to the diamond too (realmEquip through the relay, debounced).
function equip(id, slot) {
  const it = ITEM(id);
  if (!it || !REALM.canWear(id)) return;
  slot = GAME.fits(it, slot) ? slot : it.slot; // a hand item goes in whichever hand you asked for
  charData = charData || JSON.parse(JSON.stringify(DEFAULT_CHAR));
  const eq = Object.assign({}, charData.equipment);
  for (const h of ['rhand', 'lhand']) if (h !== slot && eq[h] === id) delete eq[h]; // one item, one hand
  eq[slot] = id;
  charData.equipment = eq;
  REALM.store('character', { ...charData, at: Date.now() });
  if (REALM.chainHero()) REALM.equip(eq, (err) => { if (err) toast(err.message); });
  dressHero(charData);
  floatText(P.x, 2, P.z, `Equipped ${it.name}`, '#c8ff2e');
}
// rebuild the 3D hero, the stats and the portrait from a look (its equipment, hair, skin...)
function dressHero(look) {
  charData = look;
  const pos = hero.root.position.clone(), ry = hero.root.rotation.y;
  hero.dispose();
  hero.root.removeFromParent();
  hero = makeHero(charData);
  hero.root.position.copy(pos);
  hero.root.rotation.y = ry;
  const before = stats.hp;
  Object.assign(stats, computeStats3d());
  hp = Math.max(1, Math.min(stats.hp, hp + Math.max(0, stats.hp - before)));
  showPortrait(hero);
}
function drink(id) {
  const c = CONSUMABLES[id];
  if (!c || !(field.bag[id] > 0) || hp >= stats.hp) return;
  field.bag[id] -= 1;
  const gain = Math.min(c.heal, stats.hp - hp);
  hp += gain;
  floatText(P.x, 1.8, P.z, `+${gain} HP`, '#6aff8a');
  burst(P.x, 1, P.z, '#6aff8a', 10);
  saveField();
  updateHud();
  renderBag();
}
const drinkBest = () => { const id = ['health_potion', 'big_potion', 'apple'].find((k) => field.bag[k] > 0); if (id) drink(id); };

// Jump: allowed while on the ground or just after walking off it (a short grace window).
/* ---------- moving like Sendy's Universe ----------
   The same hands as the 3D world, so walking in from Sendy Universe needs nothing new:
   WASD / arrows, Shift runs, Space jumps (again in the air: a double jump; with S held, or C, a
   ground-pound), a double-tap of Space flies (outdoors only: Space held climbs, C comes down,
   Shift blasts off, a double-tap again floats you down), W twice fast is 3 s of nitro (5 s to
   recharge; key repeats never count, taps are timed by their own stamps). Speeds in tiles
   (metres) a second. Nitro is also a dash-strike, and a pound is an area attack. */
const SPEED = { walk: 4.6, run: 8.8, nitro: 14, fly: 9, flyRun: 20, flyNitro: 30 };
const DOUBLE_TAP = 0.3, FLY_CEIL = 22, FLY_FALL = 3.2, FALL_MAX = 26, ROOF = 4.6;
const CAN_FLY = !INDOOR && !UNDER && !PIT; // no flight indoors, in the Monster Lair or the Colosseum pit
const dir = { x: 0, z: 0 }; // where the stick or keys point, in the world (unit length or 0)
const move = { flying: false, floatDown: false, jumps: 0, airSwings: 0, lastJumpAt: -1, pounding: false, poundFrom: 0, lastFwdAt: -1, fwdDown: false,
  nitroUntil: 0, nitroReady: 0, dashHit: new Set() };
const nitroOn = (now = performance.now()) => now < move.nitroUntil;
const windrunner = () => gear('feet') === 'windrunner_boots'; // the boots: longer nitro, quicker recharge
function startNitro() {
  const now = performance.now();
  if (fainted || modal || now < move.nitroReady) return;
  move.nitroUntil = now + (windrunner() ? 4500 : 3000);
  move.nitroReady = move.nitroUntil + (windrunner() ? 2500 : 5000);
  move.dashHit.clear();
  burst(P.x, 0.6, P.z, '#c8ff2e', 14);
  sfx('nitro');
}
// a fresh forward press (W, ↑, the stick, a pad) at time `at` (s): the second within 0.3 s is nitro
function forwardTap(at) {
  if (at - move.lastFwdAt <= DOUBLE_TAP) { move.lastFwdAt = -1; startNitro(); } else move.lastFwdAt = at;
}
const airborne = () => move.flying || P.grounded > 0.12;
function jump(at = performance.now() / 1000) {
  if (fainted || modal) return;
  const twice = at - move.lastJumpAt <= DOUBLE_TAP;
  move.lastJumpAt = twice ? -1 : at; // a third tap starts a new pair
  if (move.flying) { if (twice) { move.flying = false; move.floatDown = true; toast('Floating down'); } return; }
  if (twice && CAN_FLY && !move.pounding) {
    move.flying = true; move.floatDown = false; P.vy = Math.max(P.vy, 4);
    toast('Flying: Space climbs, C comes down, Shift blasts off');
    burst(P.x, P.y + 0.3, P.z, '#c8ff2e', 12);
    sfx('fly');
    return;
  }
  if (P.grounded <= 0.12) { // on the ground, or only just off it
    P.vy = 7.4;
    P.grounded = 1;
    move.jumps = 1;
    sfx('jump', 0.4);
    return;
  }
  if (move.jumps < (gear('feet') === 'hermes_sandals' ? 3 : 2)) { // a double jump (the Hermes Sandals hold one more)
    move.jumps++;
    P.vy = 7.0;
    burst(P.x, P.y + 0.1, P.z, '#ffe08a', 10);
    sfx('jump', 0.8);
  }
}
function pound() {
  if (fainted || modal || move.flying || move.pounding || P.grounded <= 0.12) return;
  move.pounding = true;
  move.poundFrom = P.y;
  P.vy = -20;
  sfx('swing', 0.6);
}
// landing a pound: everything close is knocked flat, harder the higher you came from
function poundImpact() {
  move.pounding = false;
  const q = 1 + tal('poundPct') / 100, fall = clamp(move.poundFrom / 6, 0, 1), r = (2.4 + fall * 1.2) * Math.sqrt(q), power = statNow('atk') * (1.2 + fall * 0.6) * q;
  shake = Math.max(shake, 0.22 + fall * 0.15);
  hitStop = Math.max(hitStop, 0.06);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; burst(P.x + Math.cos(a) * r * 0.7, 0.2, P.z + Math.sin(a) * r * 0.7, i % 2 ? '#c8ff2e' : '#d8c8a8', 3); }
  sfx('pound', fall);
  for (const m of monsters) if (!m.dead && Math.hypot(m.x - P.x, m.z - P.z) < r + reachOf(m, 0, 0.5)) hitMonster(m, power, { kb: 1.8, stagger: 550, quiet: true, posture: 'pound', launch: true });
  for (const g of pvpGhosts()) if (Math.hypot(g.x - P.x, g.z - P.z) < r) hitPlayer(g, power, 'R');
  if (ARENA) smashCrate(P.x, P.z);
}
/* ---------- fighting ----------
   Swing (J, a click, RT, ⚔): a three-hit combo. A press 0.15 to 0.65 s after the last swing
   carries on (and a press just before the swing is ready is kept for it); the third hit is a
   heavy one with more reach, knockback and stagger. Cast (K, a right-click, LT, ✨) fires
   whichever hand holds a wand or staff. Dodge (Q, Y, 🌀): a roll with a moment of
   invulnerability, for stamina; a double-tap of A or D is the same roll as a sidestep to the camera's left or right. Guard (R, LB): the mirror shield's parry as before; any other
   hand blocks, and the first moment of a block is a perfect parry. Lock-on (Tab, a middle
   click, R3, 🎯) keeps the camera and your swings on one foe; soft auto-aim stays the default.
   Hits stop the world for a heartbeat, crits land for more, and the camera shakes with the blow. */
const STAMINA_MAX = 100, DODGE_COST = 25, BLOCK_COST = 10, ROLL_S = 0.32, ROLL_SPEED = 11;
let stamina = STAMINA_MAX, staminaAt = 0, hitStop = 0;
const combo = { n: 0, at: -1e9, queued: 0 };
const roll = { t: 0, x: 0, z: 0, until: 0, at: -1e9 };
const guard = { until: 0, perfect: 0, ready: 0, at: -1e9 };
let lockOn = null; // the monster (or arena foe) you are locked on to
/* The deeper layer (the numbers live in realm/citadel/combat-math.js, shared with the Sendlands and the server):
   - weapons have weight: a dagger is quick and short, a hammer slow, long and heavy; swings are swept arcs that hit
     whatever the blade passes through, frame by frame (updateSwings);
   - hold the swing (J, the mouse, ⚔, RT) to charge a spin; swing in the air for an aerial cut that juggles;
   - knockback goes by mass, and a foe sent into a wall, a tree or another foe is splatted;
   - posture: blocks fill yours (a full bar breaks your guard), hits fill a foe's (a full bar breaks it open: the
     next blow crits); a guard raised just before the impact is a perfect parry: the attacker reels and your next
     hit on it is a riposte crit; a roll through a real hit is a perfect dodge: slow time for everything but you.
   In the Sendlands the catalogue's rules.combat and your talents tune it (ctx.combat); elsewhere the realm keeps its
   kinder 160 ms parry window. */
const RULES = { ...CM.RULES, parryMs: A.land ? CM.RULES.parryMs : 160 };
const TAL = {}; // talent effects ({ critPct, parryMs, … }): the Sendlands' skills fill it (ctx.combat.talents)
const tal = (k) => (A.land ? +TAL[k] || 0 : 0);
const parryMs = () => RULES.parryMs + tal('parryMs');
const blockCost = () => BLOCK_COST * (1 + tal('guardStaminaPct') / 100);
const pose = { v: 0, at: 0, stunUntil: 0, breaks: 0 }; // your posture
const postureMaxMe = () => RULES.postureMax * (1 + tal('postureMaxPct') / 100);
const stunned = () => performance.now() < pose.stunUntil;
const slow = { until: 0, ready: 0, count: 0 }; // a perfect dodge's slow time
const worldScale = (now = performance.now()) => (now < slow.until ? 0.28 : 1);
const riposte = { m: null, until: 0 };
const history = []; let historySeq = 0; // what you just did (the Shadow Self copies it): { seq, t, kind }
function remember(kind) { history.push({ seq: ++historySeq, t: performance.now(), kind }); if (history.length > 48) history.shift(); }
const hold = { on: false, at: 0, src: null, full: false }; // a held swing: past 300 ms it is charging
function spendStamina(n) {
  if (stamina < n) { floatText(P.x, 2, P.z, 'Too tired', '#9ad8ff'); return false; }
  stamina -= n;
  staminaAt = performance.now();
  return true;
}
function dodge(side = 0) {
  const now = performance.now();
  if (fainted || modal || move.flying || roll.t > 0 || P.grounded > 0.12 || stunned() || !spendStamina(DODGE_COST * (1 + tal('dodgeStaminaPct') / 100))) return;
  // roll the way you are steering, else the way you face; a sidestep (side -1 left, 1 right: A A, D D) rolls to the
  // camera's left or right and keeps you facing the way you were
  const ix = dir.x, iz = dir.z, l = Math.hypot(ix, iz);
  const a = side ? Math.atan2(Math.cos(camYaw) * side, -Math.sin(camYaw) * side) : l > 0.2 ? Math.atan2(ix, iz) : P.heading;
  roll.t = ROLL_S; roll.x = Math.sin(a) * ROLL_SPEED; roll.z = Math.cos(a) * ROLL_SPEED;
  roll.at = now;
  roll.until = now + (A.land ? RULES.perfectDodgeMs : 280); // invulnerable for most of the roll
  if (!side) P.heading = a;
  combo.n = 0; combo.queued = 0; hold.on = false;
  remember('dodge');
  burst(P.x, 0.3, P.z, '#d8c8a8', 8);
  sfx('dodge');
}
const dodging = () => performance.now() < roll.until;
function guardUp() {
  const now = performance.now();
  if (fainted || modal || now < guard.ready || stunned()) return;
  if (gear('lhand') === 'mirror_shield' || gear('rhand') === 'mirror_shield') { parry(); sfx('parry'); return; }
  guard.at = now; guard.until = now + 450; guard.perfect = now + parryMs(); guard.ready = now + 650;
  P.atkL = 0; // the off hand comes up
  remember('guard');
}
// a slipped hit: time slows for everything but you, and the roll's i-frames last through it
function perfectDodge(now = performance.now()) {
  if (now < slow.ready) return;
  const ms = RULES.slowmoMs + tal('perfectDodgeMs');
  slow.until = now + ms; slow.ready = now + ms + 1600; slow.count++;
  roll.until = Math.max(roll.until, now + ms);
  floatText(P.x, 2.2, P.z, 'Perfect!', '#9ae8ff', 'heavy');
  burst(P.x, 0.9, P.z, '#9ae8ff', 12);
  sfx('parry');
  if (tal('barrier')) { wardReady = true; } // Ward: a perfect dodge leaves a barrier
}
// your guard gives way: a moment you can't block, roll or swing
function guardBreak(now = performance.now()) {
  pose.v = 0; pose.stunUntil = now + 1000; pose.breaks++;
  guard.until = guard.perfect = 0; guard.at = -1e9; guard.ready = now + 1000;
  floatText(P.x, 2.2, P.z, 'Guard broken!', '#ff8a5a', 'heavy');
  burst(P.x, 1.1, P.z, '#ff8a5a', 12);
  sfx('heavy');
}
// cast: the hand that holds a wand or staff (the left first, so a sword-and-wand hero swings and casts)
function cast() {
  if (hero.casterL) return swing('L');
  if (hero.caster) return swing('R');
  if (gear('lhand') && !/shield|buckler|aegis|lantern|compass/.test(gear('lhand'))) return swing('L'); // dual wield: the off hand
  floatText(P.x, 2, P.z, 'Nothing to cast', '#9ad8ff');
}
const LOCK_RING = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 6, 32), new THREE.MeshBasicMaterial({ color: '#ff4a6a', transparent: true, opacity: 0.85, depthTest: false, blending: THREE.AdditiveBlending }));
LOCK_RING.rotation.x = Math.PI / 2; LOCK_RING.visible = false; LOCK_RING.renderOrder = 5;
scene.add(LOCK_RING);
function toggleLock() {
  if (lockOn) { lockOn = null; sfx('unlock'); return; }
  const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
  let best = null, bestScore = Infinity;
  const consider = (t) => {
    const dx = t.x - P.x, dz = t.z - P.z, d = Math.hypot(dx, dz);
    if (d > 14 || d < 0.2) return;
    const off = Math.abs(wrapAngle(Math.atan2(dx, dz) - Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw))));
    const ahead = Math.abs(wrapAngle(Math.atan2(dx, dz) - Math.atan2(fx, fz)));
    const score = d * 0.12 + Math.min(off, ahead) * 1.4;
    if (score < bestScore) { bestScore = score; best = t; }
  };
  for (const m of monsters) if (!m.dead && !m.asleep) consider(m);
  for (const g of pvpGhosts()) consider(g);
  if (!best) { toast('Nothing to lock on to'); return; }
  lockOn = best;
  sfx('lock');
}
function updateLock(dt) {
  if (lockOn && (lockOn.dead || lockOn.hid || fainted || Math.hypot(lockOn.x - P.x, lockOn.z - P.z) > 18 || (lockOn.type && !monsters.includes(lockOn)) || (!lockOn.type && !ghosts.has(lockOn.id)))) { lockOn = null; sfx('unlock'); }
  LOCK_RING.visible = !!lockOn;
  if (!lockOn) return;
  const h = lockOn.cfg ? (lockOn.cfg.tag || (lockOn.cfg.big ? 2.4 : lockOn.cfg.fly ? 1.7 : 1.15)) + 0.25 : HERO_H + 0.5 + (lockOn.y || 0);
  LOCK_RING.position.set(lockOn.x, h, lockOn.z);
  LOCK_RING.scale.setScalar(1 + Math.sin(performance.now() / 120) * 0.08);
  // the camera swings round behind you, facing the foe (unless you are dragging it yourself)
  if (!mouseLook() && performance.now() - lastDrag > 600) {
    const want = Math.atan2(P.x - lockOn.x, P.z - lockOn.z);
    camYaw += wrapAngle(want - camYaw) * Math.min(1, dt * 5);
  }
}
// the red edge of the screen when you are hurt, brighter for a bigger bite
function hurtFlash(frac) {
  const el = $('hurtFlash');
  if (!el) return;
  el.style.transition = 'none';
  el.style.opacity = String(clamp(0.25 + frac * 1.6, 0.25, 0.85));
  void el.offsetWidth;
  el.style.transition = '';
  el.style.opacity = '0';
}

// hand 'R' (J, K or ') or 'L' (;): each hand has its own weapon, swing and cooldown (dual wield)
/* Mana: staffs and wands spend it, everything else is free. It refills on its own like nitro
   (empty to full in 8 s, twice as fast in the safe camp). */
const MANA_MAX = 100;
const MANA_COST = { apprentice_wand: 10, oak_staff: 12, fire_wand: 15, ice_wand: 15, inferno_staff: 20, thunder_staff: 25, dragon_staff: 40 };
const endlessMana = () => gear('head') === 'archmage_hat'; // the Archmage's Hat: casting is free
let mana = MANA_MAX, manaShown = -1, manaWarned = 0, regen = 0;
const manaCost = (hand, caster) => (caster.boomerang || endlessMana() ? 0 : Math.round((MANA_COST[gear(hand === 'L' ? 'lhand' : 'rhand')] ?? 12) * (1 + tal('manaCostPct') / 100)));
function drawMana() {
  const v = endlessMana() ? -2 : Math.floor(mana);
  if (v === manaShown) return;
  manaShown = v;
  $('manaFill').style.width = v < 0 ? '100%' : `${(mana / MANA_MAX) * 100}%`;
  $('manaText').textContent = v < 0 ? 'MP \u221E' : `MP ${v} / ${MANA_MAX}`;
}
function outOfMana() {
  const bar = $('manaFill').parentElement;
  bar.classList.remove('empty'); void bar.offsetWidth; bar.classList.add('empty'); // flash the bar
  if (performance.now() - manaWarned > 1200) { manaWarned = performance.now(); floatText(P.x, 2, P.z, 'Out of mana', '#9ad8ff'); }
}
function swing(hand = 'R') {
  if (STANDS) { throwTomato(); return; } // a spectator has no fight to swing at
  if (gear(hand === 'L' ? 'lhand' : 'rhand') === 'mirror_shield') { if (!fainted && !modal) { parry(); sfx('parry'); } return; }
  if (fireballs.some((f) => f.boom && f.hand === hand)) return; // the boomerang is still out
  const L = hand === 'L', caster = L ? hero.casterL : hero.caster;
  if (fainted || modal || roll.t > 0 || stunned()) return;
  if ((L ? attackCdL : attackCd) > 0) { if (!L && !caster && attackCd < 0.18) combo.queued = performance.now(); return; } // a press just early is kept for the next swing
  // a blade: the combo's step (1, 2, then the heavy 3), if this press came in its window; in the air, an aerial cut
  const now = performance.now(), air = !caster && airborne() && !move.flying;
  let step = 0;
  if (!caster && !air) { step = CM.comboStep(combo.n, now - combo.at); combo.n = step; combo.at = now; combo.queued = 0; }
  const w = CM.weaponOf(gear(L ? 'lhand' : 'rhand')), prof = CM.swingOf(w), mv = air ? CM.AERIAL : CM.COMBO[step];
  const cd = caster ? caster.cd : [0.26, 0.28, 0.5][step] * (0.8 + 0.4 * w) * (1 - tal('comboSpeedPct') / 100);
  if (L) { attackCdL = cd; P.atkL = 0; mp.atkL = Math.round(now); }
  else { attackCd = cd; P.atk = 0; mp.atk = Math.round(now); } // stamp the swing so other players see it once
  if (caster) { // wands and staffs shoot instead, if there's the mana for it
    const cost = manaCost(hand, caster.cast || caster);
    if (mana < cost) { outOfMana(); return; }
    mana -= cost; drawMana();
    remember('cast');
    setTimeout(() => castBall(hand), 120);
    return;
  }
  remember('swing');
  // the lock-on target if it is close, else auto-aim: a swing turns onto anything within reach in front of you
  const heavy = step === 2 && !air;
  const lock = (lockOn && Math.hypot(lockOn.x - P.x, lockOn.z - P.z) < 3.2 ? lockOn : null) || assistTarget(P.x, P.z, Math.sin(P.heading), Math.cos(P.heading), heavy ? 2.6 : 2.2, heavy ? 1.0 : 0.8);
  const aim = lock ? Math.atan2(lock.x - P.x, lock.z - P.z) : P.heading;
  if (lock && !mouseLook()) P.heading = aim;
  if (heavy) { P.vx += Math.sin(aim) * 5; P.vz += Math.cos(aim) * 5; } // the heavy hit steps into it
  if (air && move.airSwings < 2) { P.vy = Math.max(P.vy, 2.4); move.airSwings++; } // an aerial cut hangs you in the air
  sfx('swing', heavy ? 1 : 0.4 + step * 0.2);
  const power = statNow('atk') * (mv.mult || 1) * prof.power;
  startSwing(hand, aim, mv, prof, power, lock, { kb: mv.kb, impulse: prof.impulse, stagger: prof.stagger * mv.stagger * (heavy ? 1 + tal('staggerPct') / 100 : 1), heavy, posture: mv.posture, launch: heavy, air });
}
/* Swept arcs: a swing is live for its active time after its windup, and the blade (a line from your hilt to its
   tip, at your weapon's reach) sweeps from a0 to a1 round you. Each frame tests only the slice it swept since the
   last, so a quick blade can't skip over a foe and a wide one catches everything in its path, once each. */
const swings = [];
function startSwing(hand, aim, mv, prof, power, lock, o) {
  const extra = lock ? clamp(Math.hypot(lock.x - P.x, lock.z - P.z) - 1.3, 0, 0.4) : 0;
  swings.push({ hand, aim, a0: aim + mv.from, a1: aim + mv.to, t: -prof.windup, dur: prof.active * (mv.time || 1), reach: prof.reach + (mv.reach || 0) + extra,
    power, o, air: !!o.air, hit: new Set(), crate: false });
}
function updateSwings(dt) {
  for (let i = swings.length - 1; i >= 0; i--) {
    const s = swings[i], t0 = s.t;
    s.t += dt;
    if (s.t <= 0) continue;
    if (fainted) { swings.splice(i, 1); continue; }
    const f0 = easeOut(clamp(t0 / s.dur, 0, 1)), f1 = easeOut(clamp(s.t / s.dur, 0, 1));
    const b0 = s.a0 + (s.a1 - s.a0) * f0, b1 = s.a0 + (s.a1 - s.a0) * f1;
    for (const m of monsters) {
      if (m.dead || s.hit.has(m)) continue;
      const my = (m.y || 0) + (m.cfg.fly ? 1.1 : 0);
      if (Math.abs(my - P.y) > (s.air ? 2.6 : 1.3)) continue;
      if (CM.sectorHit(m.x - P.x, m.z - P.z, b0, b1, s.reach, m.cfg.giant ? m.cfg.size * 0.8 : m.cfg.big ? 0.72 : 0.45)) { s.hit.add(m); hitMonster(m, s.power, s.o); }
    }
    for (const g of pvpGhosts()) {
      if (s.hit.has(g) || Math.abs((g.y || 0) - P.y) > 1.2) continue;
      if (CM.sectorHit(g.x - P.x, g.z - P.z, b0, b1, s.reach, 0.35)) { s.hit.add(g); hitPlayer(g, s.power, s.hand); }
    }
    if (ARENA && !s.crate && f1 >= 0.5) { s.crate = true; smashCrate(P.x + Math.sin(s.aim) * s.reach * 0.7, P.z + Math.cos(s.aim) * s.reach * 0.7); }
    if (s.t >= s.dur) swings.splice(i, 1);
  }
}
// a held swing: the press already swung; past 300 ms it charges, and letting go spins (power by how long you held)
function swingDown(src) {
  hold.on = true; hold.at = performance.now(); hold.src = src; hold.full = false;
  if (src !== 'free') swing('R'); // a free mouse swings on the click's release instead (a drag turns the camera)
}
function swingUp(src) {
  if (!hold.on || hold.src !== src) return;
  hold.on = false;
  const lv = CM.chargeLevel(performance.now() - hold.at);
  if (lv > 0) chargeAttack(lv);
}
const charging = (now = performance.now()) => hold.on && !hero.caster && now - hold.at > 300 && !(hold.src === 'free' && lastDrag > hold.at) && !fainted && !modal;
function chargeAttack(lv) {
  if (hero.caster || fainted || modal || roll.t > 0 || stunned() || move.flying || STANDS) return;
  if (!spendStamina(20)) return;
  const now = performance.now(), w = CM.weaponOf(gear('rhand')), prof = CM.swingOf(w), mv = CM.CHARGE;
  attackCd = Math.max(attackCd, 0.45); P.atk = 0; mp.atk = Math.round(now);
  combo.n = 0;
  remember('swing');
  shake = Math.max(shake, 0.12 + lv * 0.1);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; burst(P.x + Math.sin(a) * 1.2, 0.5, P.z + Math.cos(a) * 1.2, lv >= 1 ? '#ffe14a' : '#f4f6f0', 2); }
  sfx('heavy');
  startSwing('R', P.heading, mv, prof, statNow('atk') * CM.chargeMult(lv) * prof.power, null,
    { kb: mv.kb, impulse: prof.impulse, stagger: prof.stagger * mv.stagger * (1 + tal('staggerPct') / 100), heavy: true, posture: 'charge', launch: true, charge: lv });
}
/* hitMonster o: { kb (knockback scale), impulse, stagger (ms), heavy, quiet, posture (its kind), launch, air, magic,
   element, splat }. Crits land for 1.8×, a riposte or a broken foe always crits; every hit stops the world for a
   heartbeat and shakes the camera with its weight. Giants stagger only when their posture breaks. */
const massOf = (m) => m.cfg.mass || CM.massOf(m.cfg);
const postureMaxOf = (m) => RULES.postureMax * (m.cfg.boss ? 2.4 : m.cfg.giant ? 1.8 : 1);
function hitMonster(m, power = statNow('atk'), o = {}) {
  if (m.dead) return;
  const now = performance.now(), mass = massOf(m);
  if (m.asleep) { m.asleep = false; if (m.ai) m.ai.s = 'chase'; } // a mimic struck in its sleep is awake now
  if (m.friendly) { m.friendly = false; m.el.classList.remove('friendly'); }
  const rip = riposte.m === m && now < riposte.until, broke = m.brokenUntil > now;
  const crit = rip || broke || Math.random() < (o.heavy ? 0.2 : 0.1) + tal('critPct') / 100;
  const critMult = rip ? CM.riposteMult(RULES.critMult, tal('ripostePct')) : RULES.critMult;
  let dmg = m.cfg.land
    ? CM.damage(power, m.def ?? m.cfg.def, { crit, critMult, element: o.element, weak: m.cfg.weak, own: m.cfg.element })
    : Math.max(1, Math.round((power + Math.random() * 4) * (crit ? critMult : 1)));
  const blocked = m.guardUntil > now && !broke; // the Shadow Self raises a guard too
  if (blocked) dmg = Math.max(1, Math.round(dmg * 0.25));
  m.hp -= dmg;
  if (m.dmgLog) m.dmgLog[o.magic ? 'magic' : 'melee'] += dmg;
  m.flash = crit || o.heavy ? 0.14 : 0.09;
  const dx = m.x - P.x, dz = m.z - P.z, d = Math.hypot(dx, dz) || 1;
  shove(m, dx / d, dz / d, (o.impulse || 13) * (o.kb || 1), power);
  if (o.launch && mass <= 1.4 && !m.cfg.fly && !m.cfg.giant) m.vy = Math.max(m.vy || 0, 5.5 / mass); // up it goes
  if (o.air && (m.y || 0) > 0.05) m.vy = Math.max(m.vy || 0, 3.4); // and an aerial keeps it there
  // a foe winding up shrugs off light blows from tier 3 (read the tell: parry it or roll it); heavier ones stop it
  const armoured = m.cfg.land && m.ai && m.ai.s === 'tell' && !o.heavy && !broke && (m.cfg.tier || 1) > 2;
  if (!m.cfg.giant && !armoured) { m.stagger = Math.max(m.stagger || 0, now + (o.stagger || 220)); LANDFOE?.interrupt?.(m); }
  if (!broke && !o.splat) {
    const r = CM.postureHit(m.posture || 0, CM.postureGain(o.posture || (o.heavy ? 'heavy' : o.magic ? 'magic' : 'light'), mass, blocked ? 1.6 : 1), postureMaxOf(m));
    m.posture = r.value; m.postAt = now;
    if (r.broken) breakPosture(m, now);
  }
  if (broke && !o.splat) m.brokenUntil = 0; // the opening is spent
  const label = rip ? `Riposte! ${dmg}` : blocked ? `${dmg} blocked` : crit ? `${dmg}!` : String(dmg);
  floatText(m.x, (m.cfg.tag || (m.cfg.big ? 2.2 : 1.3)) + (m.y || 0), m.z, label, rip ? '#9ae8ff' : crit ? '#ffe14a' : o.heavy ? '#f4f6f0' : '#ffffff', crit ? 'crit' : o.heavy ? 'heavy' : '');
  if (rip) riposte.m = null;
  hitStop = Math.max(hitStop, rip ? 0.11 : crit || o.heavy ? 0.075 : 0.045);
  shake = Math.max(shake, rip ? 0.2 : crit || o.heavy ? 0.14 : 0.06);
  if (crit) burst(m.x, 1, m.z, '#ffe14a', 10);
  if (!o.quiet) sfx(crit ? 'crit' : o.heavy ? 'heavy' : 'hit', Math.min(1, dmg / 40));
  if (lockOn === m && m.hp <= 0) lockOn = null;
  if (m.hp <= 0) killMonster(m);
}
// a full posture bar: the foe reels, open, and the next blow is a critical
function breakPosture(m, now = performance.now()) {
  m.posture = 0; m.brokenUntil = now + 2000; m.stagger = now + 1700; m.breaks = (m.breaks || 0) + 1;
  m.slamAt = m.lungeAt = undefined; // a giant's wind-up comes apart too
  LANDFOE?.interrupt?.(m);
  floatText(m.x, (m.cfg.tag || 1.3) + 0.5 + (m.y || 0), m.z, 'Broken!', '#ffffff', 'heavy');
  burst(m.x, 1.1, m.z, '#ffffff', 16);
  sfx('crit');
}
// knockback: an impulse over the foe's mass gives its speed, which friction then bleeds away (the monster loop)
function shove(m, ux, uz, impulse, power = 0) {
  if (m.cfg.giant && !A.land && !(m.brokenUntil > performance.now())) return; // the Hollow's giants stand their ground
  const sp = CM.knock(impulse, massOf(m));
  if (sp < 0.4) return;
  m.kvx = ux * sp; m.kvz = uz * sp; m.kb = 1; m.kbPow = power || statNow('atk'); m.bumped = null;
}
// sent flying into something solid: splat damage by speed, a stagger, and a hit on its posture
function splatFoe(m, speed, fixed) {
  const dmg = fixed ?? CM.splatDamage(m.kbPow || statNow('atk'), speed, tal('splatPct'));
  if (!dmg || m.dead) return;
  m.hp -= dmg;
  if (m.dmgLog) m.dmgLog.melee += dmg;
  m.splats = (m.splats || 0) + 1;
  if (!m.cfg.giant) m.stagger = Math.max(m.stagger || 0, performance.now() + 650);
  const r = CM.postureHit(m.posture || 0, CM.postureGain('splat', massOf(m)), postureMaxOf(m));
  m.posture = r.value; m.postAt = performance.now();
  if (r.broken) breakPosture(m);
  floatText(m.x, (m.cfg.tag || 1.3) + 0.3 + (m.y || 0), m.z, `${dmg} splat!`, '#ffd23a', 'heavy');
  burst(m.x, 0.7, m.z, '#ffd23a', 12);
  shake = Math.max(shake, 0.16); hitStop = Math.max(hitStop, 0.06);
  sfx('heavy', 0.8);
  if (m.hp <= 0) killMonster(m);
}
// take a monster out of the world for good (a land foe the spawn manager let go, or one long fallen)
function dropMonster(m) {
  const i = monsters.indexOf(m);
  if (i >= 0) monsters.splice(i, 1);
  scene.remove(m.view.g);
  m.el.remove();
  if (m.view.ring) scene.remove(m.view.ring, m.view.disc);
  if (m.view.lane) scene.remove(m.view.lane);
  if (lockOn === m) lockOn = null;
  m.dead = true; m.dying = 2;
}
// PvP: the arena, and the Sendlands' outer rim (both of you on it; the server checks every hit)
const rimPvp = (x, z) => !!(LANDFOE && LANDFOE.pvp(x, z));
function pvpGhosts() {
  if (!ARENA && !(A.land && rimPvp(P.x, P.z))) return [];
  const out = [];
  for (const g of ghosts.values()) if (!g.dead && !g.hid && (ARENA || rimPvp(g.x, g.z))) out.push(g);
  return out;
}
// the element in a hand: what its shots carry (fire, frost, storm; light is the Spirit's)
const ELEMENT_OF = { fire_wand: 'fire', inferno_staff: 'fire', dragon_staff: 'fire', ice_wand: 'frost', thunder_staff: 'storm' };
const handElement = (hand) => ELEMENT_OF[gear(hand === 'L' ? 'lhand' : 'rhand')] || null;
/* The fight's own HUD bits, made here so every area has them: your posture bar under stamina (it shows only while
   it holds something), the charge ring at your feet, and the blue edge of slow time after a perfect dodge. */
let POSE_BAR; // made on the first frame (the HUD's helpers come later in this file)
const makePoseBar = () => {
  const st = document.getElementById('stFill') && document.getElementById('stFill').parentElement;
  if (!st) return null;
  const bar = document.createElement('div');
  bar.className = 'hp st pose';
  bar.title = 'Posture: blocks fill it; when it is full your guard breaks';
  bar.style.cssText = 'height:4px;margin-top:3px;opacity:0;transition:opacity .3s';
  const fill = document.createElement('div');
  fill.style.cssText = 'height:100%;width:0;background:linear-gradient(90deg,#ffd23a,#ff5a2a);transition:width .12s';
  bar.appendChild(fill);
  st.after(bar);
  return { bar, fill, shown: -1 };
};
const SLOW_EDGE = Object.assign(document.createElement('div'), { hidden: true });
SLOW_EDGE.style.cssText = 'position:fixed;inset:0;z-index:2;pointer-events:none;box-shadow:inset 0 0 90px rgba(120,210,255,.55);background:rgba(90,160,255,.06)';
document.body.appendChild(SLOW_EDGE);
const CHARGE_RING = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.9, 40), new THREE.MeshBasicMaterial({ color: '#f4f6f0', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
CHARGE_RING.rotation.x = -Math.PI / 2; CHARGE_RING.visible = false;
scene.add(CHARGE_RING);
function updateCombatFx(dt, now) {
  if (POSE_BAR === undefined) POSE_BAR = makePoseBar();
  if (POSE_BAR) {
    const v = Math.round((pose.v / postureMaxMe()) * 100);
    if (v !== POSE_BAR.shown) { POSE_BAR.shown = v; POSE_BAR.fill.style.width = `${v}%`; POSE_BAR.bar.style.opacity = v > 0 || stunned() ? '1' : '0'; }
  }
  SLOW_EDGE.hidden = now >= slow.until;
  const on = charging(now);
  CHARGE_RING.visible = on;
  if (on) {
    const lv = CM.chargeLevel(now - hold.at);
    CHARGE_RING.position.set(P.x, P.y + 0.06, P.z);
    CHARGE_RING.scale.setScalar(0.6 + lv * 0.9);
    CHARGE_RING.material.opacity = 0.35 + 0.5 * lv;
    CHARGE_RING.material.color.set(lv >= 1 ? '#ffe14a' : '#f4f6f0');
    if (lv >= 1 && !hold.full) { hold.full = true; burst(P.x, 1, P.z, '#ffe14a', 10); sfx('lock'); }
    if (Math.random() < dt * 20) { (hero.tipWorld || (() => V.set(P.x, 1, P.z)))(V); burst(V.x, V.y, V.z, lv >= 1 ? '#ffe14a' : '#f4f6f0', 1); }
  }
}
// Magic balls from wands and staffs: fly straight ahead from the tip, hit the first monster
// (staffs with `aoe` also splash nearby ones), and burst on trees, walls and buildings.
const fireballs = [], blasts = [];
const FB_LIGHTS = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight('#ff8a3a', 0, 7, 1.6); scene.add(l); return l; }); // pooled: adding lights live recompiles shaders
const FB_GEO = new THREE.SphereGeometry(1, 16, 12);
function castBall(hand = 'R') {
  const c = hand === 'L' ? hero.casterL : hero.caster;
  if (!c || fainted) return;
  (hand === 'L' ? hero.tipWorldL : hero.tipWorld)(V);
  // aim from the tip at a point straight ahead of the player, so shots from either hand converge on the target line
  const ax = P.x + Math.sin(P.heading) * 8 - V.x, az = P.z + Math.cos(P.heading) * 8 - V.z, al = Math.hypot(ax, az) || 1;
  let dx = ax / al, dz = az / al, dy = 0;
  let x = V.x + dx * 0.2, z = V.z + dz * 0.2, y = clamp(V.y, 0.7, 1.4);
  if (shoulder) { // from your hand to the point under the crosshair, 30 tiles out along the camera
    camera.getWorldDirection(SEG);
    const tx = camera.position.x + SEG.x * 30, ty = camera.position.y + SEG.y * 30, tz = camera.position.z + SEG.z * 30;
    const L = Math.hypot(tx - x, ty - y, tz - z) || 1;
    dx = (tx - x) / L; dy = (ty - y) / L; dz = (tz - z) / L;
  }
  if (firstPerson) { // straight out from the eyes, a little to the side of the hand that cast it
    camera.getWorldDirection(SEG);
    const side = hand === 'L' ? -0.25 : 0.25;
    x = camera.position.x + SEG.x * 0.6 - SEG.z * side; y = camera.position.y - 0.2 + SEG.y * 0.6; z = camera.position.z + SEG.z * 0.6 + SEG.x * side;
    dx = SEG.x; dy = SEG.y; dz = SEG.z;
  }
  if (c.pillar) { spawnPillar(pillarSpot(c), c, hand); return; }
  const lock = assistTarget(x, z, dx, dz, c.range);
  if (lock) { const L = Math.hypot(lock.x - x, lock.y - y, lock.z - z) || 1; dx = (lock.x - x) / L; dy = (lock.y - y) / L; dz = (lock.z - z) / L; }
  /* Real ballistics: the shot flies an arc under gravity to where it should land. On a target that is where the
     target will be when it arrives (lead by its speed); in the crosshair views where the crosshair points; else a
     little short of the staff's range, at body height. */
  let to;
  if (lock) { const t = lock.ref, vel = t && t.velX !== undefined ? { x: t.velX, z: t.velZ } : { x: 0, z: 0 }; to = CM.lead({ x, z }, lock, vel, c.speed || 15, 1); to.y = lock.y; }
  else if (shoulder || firstPerson) { const r = Math.min(c.range * 0.9, 30); to = { x: x + dx * r, y: y + dy * r, z: z + dz * r }; }
  else to = { x: x + dx * c.range * 0.85, y: 0.6, z: z + dz * c.range * 0.85 };
  const fb = spawnShot(x, y, z, dx, dy, dz, c, hand, to);
  if (fb) fb.el = handElement(hand);
}
/* The Inferno Staff's pillar of flame: a spot on the floor (what auto-aim is on, where the
   crosshair meets the ground, or where the aim ring sits) glows and blinks for a second, then a
   column of fire erupts there and burns everything standing in it. */
const pillars = [];
function pillarSpot(c) {
  const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
  const lock = assistTarget(P.x, P.z, fx, fz, c.range);
  if (lock) return { x: lock.x, z: lock.z };
  if (mouseLook()) {
    camera.getWorldDirection(SEG);
    const flat = Math.hypot(SEG.x, SEG.z) || 1;
    let d = c.range * 0.6;
    if (SEG.y < -0.02) d = Math.min(c.range, Math.hypot(SEG.x, SEG.z) * (camera.position.y / -SEG.y));
    const ox = camera.position.x - P.x, oz = camera.position.z - P.z; // the camera sits at (or just behind) you
    return { x: P.x + ox + (SEG.x / flat) * d, z: P.z + oz + (SEG.z / flat) * d };
  }
  const a = aimPoint();
  if (a) return { x: a.x, z: a.z };
  return { x: P.x + fx * 7, z: P.z + fz * 7 };
}
function spawnPillar(at, c, hand) {
  const r = c.aoe, g = new THREE.Group(), y0 = groundAt(at.x, at.z, 0) + 0.05;
  const mark = new THREE.MeshBasicMaterial({ color: '#ff3a1a', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 40), mark);
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.1, r, 48), new THREE.MeshBasicMaterial({ color: '#ffb03a', transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
  for (const m of [disc, ring]) { m.rotation.x = -Math.PI / 2; g.add(m); }
  g.position.set(at.x, y0, at.z);
  scene.add(g);
  pillars.push({ g, disc, ring, x: at.x, z: at.z, r, c, hand, age: 0, fired: false, col: null });
}
function updatePillars(dt) {
  for (let i = pillars.length - 1; i >= 0; i--) {
    const p = pillars[i];
    p.age += dt;
    if (!p.fired) { // the warning: blink faster as it gets close
      const on = Math.sin(p.age * (8 + p.age * 18)) > 0;
      p.disc.material.opacity = on ? 0.5 : 0.18;
      p.ring.scale.setScalar(1 + (1 - p.age) * 0.15);
      if (p.age >= 1) {
        p.fired = true;
        const col = new THREE.Group();
        const outer = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.85, p.r, 6, 28, 1, true),
          new THREE.MeshBasicMaterial({ color: '#ff5a1a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        const inner = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.45, p.r * 0.6, 6, 20, 1, true),
          new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        outer.position.y = inner.position.y = 3;
        col.add(outer, inner);
        col.position.set(p.x, p.g.position.y, p.z);
        col.scale.y = 0.1;
        scene.add(col);
        p.col = col;
        for (let k = 0; k < 6; k++) burst(p.x + (Math.random() - 0.5) * p.r, 0.3 + k * 0.6, p.z + (Math.random() - 0.5) * p.r, k % 2 ? '#ffe08a' : '#ff5a1a', 6);
        shake = Math.max(shake, 0.25);
        const power = (statNow('atk') * 0.6 + statNow('mag') * 1.4) * 1.8;
        for (const m of monsters) if (!m.dead && Math.hypot(m.x - p.x, m.z - p.z) < p.r + (m.cfg.giant ? 1 : 0.3)) hitMonster(m, power, { magic: true, element: 'fire', posture: 'heavy', launch: true });
        for (const gh of pvpGhosts()) if (Math.hypot(gh.x - p.x, gh.z - p.z) < p.r) hitPlayer(gh, power, p.hand, true);
        if (ARENA) smashCrate(p.x, p.z);
      }
    } else { // the column shoots up, then fades
      const t = (p.age - 1) / 0.55;
      p.col.scale.y = Math.min(1, 0.1 + t * 3);
      p.col.children.forEach((m, j) => { m.material.opacity = (j ? 0.9 : 0.8) * (1 - t); m.rotation.y += dt * (j ? -6 : 4); });
      p.disc.material.opacity = 0.5 * (1 - t);
      p.ring.material.opacity = 0.95 * (1 - t);
      if (t >= 1) {
        for (const o of [p.g, p.col]) { scene.remove(o); o.traverse((m) => { if (m.material) m.material.dispose(); if (m.geometry) m.geometry.dispose(); }); }
        pillars.splice(i, 1);
      }
    }
  }
}
/* Auto-aim: when you're already roughly facing something (within about 23 degrees) and it's in
   range, your shot bends onto it, and a sword swing turns onto anything within reach. Toggled with
   L or the target button; on by default, and remembered. */
let autoAim = true;
try { autoAim = localStorage.getItem('realm_aim') !== '0'; } catch (e) {}
function setAutoAim(on) {
  autoAim = on;
  try { localStorage.setItem('realm_aim', on ? '1' : '0'); } catch (e) {}
  $('aimBtn').classList.toggle('on', on);
  toast(on ? 'Auto-aim on (L to turn off)' : 'Auto-aim off (L to turn on)');
}
function assistTarget(ox, oz, dx, dz, range, cone = 0.4) {
  if (!autoAim) return null;
  const facing = Math.atan2(dx, dz);
  let best = null, bestScore = Infinity;
  const consider = (t, y, kind) => {
    const tx = t.x - ox, tz = t.z - oz, d = Math.hypot(tx, tz);
    if (d < 0.3 || d > range) return;
    const off = Math.abs(wrapAngle(Math.atan2(tx, tz) - facing));
    if (off > cone) return;
    const score = off * 4 + d * 0.05; // mostly how close to your aim, a little how near
    if (score < bestScore) { bestScore = score; best = { x: t.x, y, z: t.z, kind, ref: t }; }
  };
  for (const m of monsters) if (!m.dead && !m.asleep) consider(m, (m.y || 0) + (m.cfg.giant ? 1.3 : m.cfg.fly ? 1.1 : 0.6), 'monster');
  for (const g of pvpGhosts()) consider(g, (g.y || 0) + 1.0, 'player');
  return best;
}

// One magic shot, from a point along a direction. A boomerang is a spinning cross of wood rather
// than a ball, and flies out and back (see updateBoomerang) instead of bursting on what it hits.
function spawnShot(x, y, z, dx, dy, dz, c, hand, to) {
  const s = c.size, g = new THREE.Group();
  let halo;
  if (c.boomerang) {
    const wood = new THREE.MeshBasicMaterial({ color: c.color });
    for (const r of [0.45, -0.45]) {
      const arm = new THREE.Mesh(HZ_BOX, wood);
      arm.scale.set(0.5, 0.06, 0.12);
      arm.rotation.y = r;
      arm.position.set(Math.sin(r) * 0.12, 0, Math.cos(r) * 0.12);
      g.add(arm);
    }
    halo = g;
  } else {
    const core = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: '#fff4c0' }));
    core.scale.setScalar(0.11 * s);
    const shell = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: c.color }));
    shell.scale.setScalar(0.2 * s);
    halo = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(0.38 * s);
    g.add(core, shell, halo);
    if (c.dragon) { // a dragon's head leads the ball: snout, horns and two burning eyes
      const red = new THREE.MeshBasicMaterial({ color: '#c8281e' }), bone = new THREE.MeshBasicMaterial({ color: '#efe2c0' });
      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.16 * s, 0.42 * s, 8), red);
      snout.rotation.x = Math.PI / 2; snout.position.z = 0.32 * s; g.add(snout);
      for (const sx of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.035 * s, 0.26 * s, 6), bone);
        horn.position.set(sx * 0.11 * s, 0.17 * s, -0.04 * s); horn.rotation.set(-0.9, 0, sx * -0.35); g.add(horn);
        const eye = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: '#ffe23a' }));
        eye.scale.setScalar(0.035 * s); eye.position.set(sx * 0.09 * s, 0.08 * s, 0.17 * s); g.add(eye);
      }
    }
  }
  g.position.set(x, y, z);
  if (c.dragon) g.lookAt(x + dx, y + dy, z + dz);
  scene.add(g);
  const light = c.boomerang ? null : FB_LIGHTS.find((l) => !l.userData.busy);
  if (light) { light.userData.busy = true; light.color.set(c.color); light.intensity = 6; }
  const fb = { g, halo, x, y, z, dx, dy, dz, dist: 0, light, c, trailT: 0, hand };
  if (c.boomerang) fb.boom = { back: false, hit: new Set(), age: 0 };
  else if (to) { // an arc: launch velocity for the flight time to `to` under the shot's gravity (heavier staff balls drop more)
    const grav = c.grav ?? (c.aoe ? 6 : 3.5), v = CM.ballistic({ x, y, z }, to, CM.flightTime(Math.hypot(to.x - x, to.z - z), c.speed || 15), grav);
    Object.assign(fb, { vx: v.vx, vy: v.vy, vz: v.vz, grav });
  }
  fireballs.push(fb);
  burst(x, y, z, c.color, 5);
  return fb;
}
// a shot fired from the player at a point on the ground — what a mirror shield sends back
const MIRROR_SHOT = { color: '#cfefff', cd: 0, range: 16, aoe: 0, size: 1.1, speed: 20 };
function shootAt(tx, tz, c = MIRROR_SHOT) {
  const dx = tx - P.x, dz = tz - P.z, d = Math.hypot(dx, dz) || 1;
  return spawnShot(P.x + dx / d * 0.6, P.y + 1.1, P.z + dz / d * 0.6, dx / d, 0, dz / d, c, 'L');
}
// Where the next magic ball would stop. In third person a shot flies straight along the
// player's heading (castBall aims both hands at a point 8 tiles ahead), so this marches that
// same line with the same stop tests updateFireballs uses, and the HUD draws a ring there.
function aimPoint() {
  if (STANDS) {
    if (fainted) return null;
    const to = tomatoTarget();
    return { x: to.x, y: 0, z: to.z, dist: Math.hypot(to.x - P.x, to.z - P.z), hit: 'tomato' };
  }
  const c = hero.caster || hero.casterL;
  if (!c || fainted || mouseLook()) return null;
  const dx = Math.sin(P.heading), dz = Math.cos(P.heading), y = clamp(P.y + 1.05, 0.7, 1.4);
  const lock = assistTarget(P.x, P.z, dx, dz, c.range);
  if (lock) return { x: lock.x, y: lock.y, z: lock.z, dist: Math.hypot(lock.x - P.x, lock.z - P.z), hit: lock.kind };
  const stopAt = (dist) => { // what the shot would run into at this distance, or null
    const x = P.x + dx * dist, z = P.z + dz * dist;
    for (const m of monsters) {
      if (m.dead) continue;
      const my = m.cfg.fly ? 1.1 : 0.5;
      if (Math.hypot(m.x - x, m.z - z) < reachOf(m, 0.75, 1.3) && Math.abs(my - y) < (m.cfg.giant ? 2.5 : 1.2)) return 'monster';
    }
    for (const g of pvpGhosts()) {
      if (Math.hypot(g.x - x, g.z - z) < 0.7 && y > g.y && y < g.y + 1.8) return 'player';
    }
    const cx = Math.floor(x), cz = Math.floor(z);
    if (cx < 0 || cz < 0 || cx >= MAP_W || cz >= MAP_H || (blocked[cz][cx] && waterAt(x * T, z * T) < 0)
      || circles.some(([ox, oz, r]) => Math.hypot(x - ox, z - oz) < r)) return 'wall';
    if (y <= groundAt(x, z, y) + 0.05 || blockCellAt(x, y, z)) return 'ground';
    return null;
  };
  const STEP = 0.25;
  for (let dist = STEP; dist <= c.range; dist += STEP) {
    const hit = stopAt(dist);
    if (!hit) continue;
    // binary search back over the last step, so the ring slides instead of snapping in
    // quarter-tile jumps as you turn — that stepping is what reads as jerk
    let lo = dist - STEP, hi = dist;
    for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; if (stopAt(mid)) hi = mid; else lo = mid; }
    return { x: P.x + dx * hi, y, z: P.z + dz * hi, dist: hi, hit };
  }
  return { x: P.x + dx * c.range, y, z: P.z + dz * c.range, dist: c.range, hit: 'range' };
}
/* ---------- tomatoes ----------
   A spectator's only verb. It lobs over the rail, splats on whoever it hits, and does
   nothing else: no damage, no slow, no knockback, no stamina. The thrower broadcasts the
   two end points and everyone else plays the same arc, so the pit agrees on what it saw. */
const tomatoes = [];
const TOMATO_GEO = new THREE.SphereGeometry(1, 10, 8);
let lastThrow = -1e9;

// where the camera is pointing, flattened onto the sand and kept inside the pit
function tomatoTarget() {
  AIM.setFromCamera(AIM_NDC.set(mouse.has && !mouseLook() ? mouse.x : 0, mouse.has && !mouseLook() ? mouse.y : 0), camera);
  const o = AIM.ray.origin, d = AIM.ray.direction;
  const t = d.y < -0.01 ? -o.y / d.y : 60;
  let x = o.x + d.x * t, z = o.z + d.z * t;
  const dx = x - ARENA_X, dz = z - ARENA_Z, r = Math.hypot(dx, dz);
  if (r > ARENA_R - 1) { x = ARENA_X + dx / r * (ARENA_R - 1); z = ARENA_Z + dz / r * (ARENA_R - 1); }
  return { x, y: 0, z };
}

function spawnTomato(from, to) {
  const m = new THREE.Mesh(TOMATO_GEO, new THREE.MeshBasicMaterial({ color: '#d8372a' }));
  m.scale.setScalar(0.16);
  m.position.set(from.x, from.y, from.z);
  scene.add(m);
  const v = tomatoArc(from, to);
  tomatoes.push({ m, x: from.x, y: from.y, z: from.z, vx: v.vx, vy: v.vy, vz: v.vz, age: 0 });
}

function throwTomato() {
  if (!STANDS || fainted || modal) return;
  const now = performance.now();
  if (now - lastThrow < TOMATO_COOLDOWN_MS) return;
  lastThrow = now;
  const from = { x: P.x, y: P.y + 1.1, z: P.z }, to = tomatoTarget();
  spawnTomato(from, to);
  if (mp.live) mp.channel.send({ type: 'broadcast', event: 'tomato', payload: {
    id: mp.id, fx: +from.x.toFixed(2), fy: +from.y.toFixed(2), fz: +from.z.toFixed(2),
    tx: +to.x.toFixed(2), ty: 0, tz: +to.z.toFixed(2) } });
}

function splat(t) {
  burst(t.x, t.y, t.z, '#d8372a', 10);
  burst(t.x, t.y, t.z, '#8ad84a', 3); // a little stalk green in the mess
  scene.remove(t.m);
  t.m.material.dispose();
}

function updateTomatoes(dt) {
  for (let i = tomatoes.length - 1; i >= 0; i--) {
    const t = tomatoes[i];
    t.age += dt;
    t.vy -= TOMATO_GRAVITY * dt;
    t.x += t.vx * dt; t.y += t.vy * dt; t.z += t.vz * dt;
    t.m.position.set(t.x, t.y, t.z);
    let on = t.y <= 0.05;
    if (!on && t.age > 0.12) { // a body in the way wears it
      for (const g of ghosts.values()) if (Math.hypot(g.x - t.x, g.z - t.z) < 0.6 && t.y > g.y && t.y < g.y + 1.9) on = true;
      if (!STANDS && Math.hypot(P.x - t.x, P.z - t.z) < 0.6 && t.y > P.y && t.y < P.y + 1.9) on = true;
    }
    if (on || t.age > 4) { splat(t); tomatoes.splice(i, 1); }
  }
}

const aimSmooth = { on: false, x: 0, y: 0 };
const ARC_DOTS = 9;
function drawAimArc(a) {
  const box = $('aimArc');
  if (!a) { if (!box.hidden) box.hidden = true; return; }
  while (box.children.length < ARC_DOTS) box.appendChild(document.createElement('i'));
  const from = { x: P.x, y: P.y + 1.1, z: P.z }, v = tomatoArc(from, a), T = v.flightMs / 1000;
  for (let i = 0; i < ARC_DOTS; i++) {
    const t = (i + 1) / (ARC_DOTS + 1) * T, dot = box.children[i];
    const at = toScreen(from.x + v.vx * t, from.y + v.vy * t - TOMATO_GRAVITY * t * t / 2, from.z + v.vz * t);
    dot.style.display = at ? 'block' : 'none';
    if (at) { dot.style.left = `${at[0]}px`; dot.style.top = `${at[1]}px`; dot.style.opacity = 0.35 + 0.65 * (i / ARC_DOTS); }
  }
  if (box.hidden) box.hidden = false;
}

/* ---------- what the new weapons add to a hit ---------- */
const bolts = [];
// ice: whatever it hits moves at a fraction of its speed for a while
function chillMonster(m, c) {
  if (!c.slow) return;
  m.chill = performance.now() + c.slow.ms;
  m.chillMul = c.slow.mul;
  burst(m.x, 0.8, m.z, '#cfefff', 8);
  floatText(m.x, 1.6, m.z, 'Slowed', '#9ae8ff');
}
// thunder: the strike jumps from what it hit to the nearest targets after it
function chainFrom(fb, first, power) {
  const n = fb.c.chain;
  if (!n) return;
  const pool = monsters.filter((m) => !m.dead && m !== first)
    .concat(pvpGhosts().filter((g) => g !== first));
  const near = pool.map((q) => [q, Math.hypot(q.x - first.x, q.z - first.z)]).filter(([, d]) => d < 4.5)
    .sort((a, b) => a[1] - b[1]).slice(0, n);
  let from = first;
  for (const [q] of near) {
    drawBolt(from.x, from.z, q.x, q.z);
    if (ghosts.has(q.id) && ghosts.get(q.id) === q) hitPlayer(q, power * 0.6, fb.hand, true);
    else hitMonster(q, power * 0.6, { magic: true, element: 'storm' });
    from = q;
  }
}
function drawBolt(x1, z1, x2, z2) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const m = new THREE.Mesh(HZ_BOX, new THREE.MeshBasicMaterial({ color: '#fff27a', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.scale.set(0.09, 0.09, len);
  m.position.set((x1 + x2) / 2, 1.0, (z1 + z2) / 2);
  m.rotation.y = Math.atan2(x2 - x1, z2 - z1);
  scene.add(m);
  bolts.push({ m, age: 0 });
  burst(x2, 1.0, z2, '#fff27a', 8);
}
// a boomerang flies out to its range (or the first wall), turns, and homes back to the thrower,
// hitting each thing once on the way out and once on the way back; it never bursts
function updateBoomerang(fb, dt) {
  const b = fb.boom, step = (fb.c.speed || 13) * dt;
  b.age += dt;
  fb.g.rotation.y += dt * 20;
  if (!b.back) {
    fb.x += fb.dx * step; fb.z += fb.dz * step; fb.dist += step;
    const cx = Math.floor(fb.x), cz = Math.floor(fb.z);
    const wall = cx < 0 || cz < 0 || cx >= MAP_W || cz >= MAP_H || blocked[cz][cx] || circles.some(([x, z, r]) => Math.hypot(fb.x - x, fb.z - z) < r);
    if (wall || fb.dist >= fb.c.range) { b.back = true; b.hit = new Set(); }
  } else {
    const dx = P.x - fb.x, dz = P.z - fb.z, d = Math.hypot(dx, dz) || 1;
    if (d < 0.7) { burst(P.x, 1.1, P.z, fb.c.color, 4); return true; } // caught
    fb.x += dx / d * step * 1.15; fb.z += dz / d * step * 1.15;
  }
  fb.y = damp(fb.y, P.y + 1.0, 4, dt);
  fb.g.position.set(fb.x, fb.y, fb.z);
  const power = statNow('atk') * 1.1 + 4;
  for (const m of monsters) {
    if (m.dead || b.hit.has(m)) continue;
    if (Math.hypot(m.x - fb.x, m.z - fb.z) < reachOf(m, 0.8, 1.3)) { b.hit.add(m); hitMonster(m, power); }
  }
  for (const g of pvpGhosts()) {
    if (b.hit.has(g)) continue;
    if (Math.hypot(g.x - fb.x, g.z - fb.z) < 0.75) { b.hit.add(g); hitPlayer(g, power, fb.hand, false); }
  }
  return b.age > 6; // lost: never strand one in the air
}
function dropShot(fb) {
  scene.remove(fb.g);
  fb.g.traverse((o) => o.material && o.material.dispose());
  if (fb.light) { fb.light.userData.busy = false; fb.light.intensity = 0; }
}

function explode(fb) {
  const { x, y, z, c } = fb;
  burst(x, y, z, c.color, 14);
  burst(x, y, z, '#fff4c0', 6);
  const b = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
  b.position.set(x, y, z);
  scene.add(b);
  blasts.push({ m: b, age: 0, r: 0.6 + c.aoe * 0.6 });
  if (ARENA) smashCrate(x, z);
  const splash = (statNow('atk') * 0.5 + statNow('mag') * 0.8) * (c.dmg || 1);
  if (c.dragon) { burst(x, y, z, '#ffcf3a', 24); shake = Math.max(shake, 0.3); }
  const aoe = c.aoe * (1 + tal('aoePct') / 100);
  if (c.aoe) for (const m of monsters) if (!m.dead && Math.hypot(m.x - x, m.z - z) < aoe) hitMonster(m, splash * (fb.mult || 1), { magic: true, element: fb.el, impulse: 9 });
  if (c.aoe) for (const g of pvpGhosts()) if (g !== fb.foe && Math.hypot(g.x - x, g.z - z) < aoe) hitPlayer(g, splash, fb.hand, true);
  scene.remove(fb.g);
  fb.g.traverse((o) => o.material && o.material.dispose());
  if (fb.light) { fb.light.userData.busy = false; fb.light.intensity = 0; }
}
function updateFireballs(dt, t) {
  updatePillars(dt);
  for (let i = fireballs.length - 1; i >= 0; i--) {
    const fb = fireballs[i], step = (fb.c.speed || 15) * dt;
    if (fb.boom) { if (updateBoomerang(fb, dt)) { dropShot(fb); fireballs.splice(i, 1); } continue; }
    if (fb.vx !== undefined) { fb.vy -= fb.grav * dt; fb.x += fb.vx * dt; fb.y += fb.vy * dt; fb.z += fb.vz * dt; fb.dist += Math.hypot(fb.vx, fb.vz) * dt; }
    else { fb.x += fb.dx * step; fb.y += fb.dy * step; fb.z += fb.dz * step; fb.dist += step; }
    fb.g.position.set(fb.x, fb.y, fb.z);
    fb.halo.scale.setScalar(0.38 * fb.c.size * (1 + Math.sin(t * 40) * 0.12));
    if (fb.light) fb.light.position.copy(fb.g.position);
    fb.trailT += dt;
    if (fb.trailT > 0.03) { fb.trailT = 0; burst(fb.x, fb.y, fb.z, fb.c.color, fb.c.dragon ? 3 : 1); }
    let hit = null;
    for (const m of monsters) {
      if (m.dead) continue;
      const my = m.cfg.fly ? 1.1 : 0.5;
      if (Math.hypot(m.x - fb.x, m.z - fb.z) < reachOf(m, 0.75, 1.3) && Math.abs(my - fb.y) < (m.cfg.giant ? 2.5 : 1.2)) { hit = m; break; }
    }
    const cx = Math.floor(fb.x), cz = Math.floor(fb.z);
    const wall = cx < 0 || cz < 0 || cx >= MAP_W || cz >= MAP_H || (blocked[cz][cx] && waterAt(fb.x * T, fb.z * T) < 0)
      || circles.some(([x, z, r]) => Math.hypot(fb.x - x, fb.z - z) < r);
    for (const g of pvpGhosts()) if (Math.hypot(g.x - fb.x, g.z - fb.z) < 0.7 && fb.y > g.y && fb.y < g.y + 1.8) { fb.foe = g; break; }
    const power = (statNow('atk') * 0.6 + statNow('mag') * 1.4) * (fb.c.dmg || 1);
    if (hit) { hitMonster(hit, power * (fb.mult || 1), { magic: true, element: fb.el, impulse: 8 }); chillMonster(hit, fb.c); chainFrom(fb, hit, power); }
    if (fb.foe) { hitPlayer(fb.foe, power, fb.hand, true, fb.c.slow); chainFrom(fb, fb.foe, power); }
    const landed = fb.y <= 0.05 || fb.y <= groundAt(fb.x, fb.z, fb.y) + 0.05 || blockCellAt(fb.x, fb.y, fb.z);
    // an unopened drop crate stops a shot, so a caster can break it open like a sword can
    let crate = false;
    if (ARENA) for (const v of HAZ.views.values()) {
      if (v.e.kind === 'crate' && v.fired && !v.pickup && fb.y < 1.7 && Math.hypot(v.e.x - fb.x, v.e.z - fb.z) < 0.9) { crate = true; break; }
    }
    if (hit || fb.foe || wall || landed || crate || fb.dist > fb.c.range * (fb.vx !== undefined ? 1.4 : 1)) { explode(fb); fireballs.splice(i, 1); }
  }
  for (let i = bolts.length - 1; i >= 0; i--) { // thunder's jumps fade out quickly
    const b = bolts[i];
    b.age += dt / 0.22;
    b.m.material.opacity = 0.9 * (1 - b.age);
    if (b.age >= 1) { scene.remove(b.m); b.m.material.dispose(); bolts.splice(i, 1); }
  }
  for (let i = blasts.length - 1; i >= 0; i--) {
    const b = blasts[i];
    b.age += dt / 0.28;
    b.m.scale.setScalar(b.r * (0.4 + b.age));
    b.m.material.opacity = 0.6 * (1 - b.age);
    if (b.age >= 1) { scene.remove(b.m); b.m.material.dispose(); blasts.splice(i, 1); }
  }
}

function burst(x, y, z, color, n = 10) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, mesh = new THREE.Mesh(GEO.box, new THREE.MeshBasicMaterial({ color, transparent: true }));
    mesh.scale.setScalar(0.08);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    sparks.push({ mesh, v: [Math.cos(a) * 2.5, 2 + Math.random() * 1.5, Math.sin(a) * 2.5], age: 0, life: 0.5 });
  }
}
function killMonster(m) {
  m.dead = true;
  LANDSYS?.onKill?.(m);
  m.dying = 0;
  m.el.remove();
  if (m.view.ring) scene.remove(m.view.ring, m.view.disc); // the golem's slam warning goes with him
  m.slamAt = m.lungeAt = undefined;
  burst(m.x, 0.5, m.z, m.cfg.big ? '#c06aff' : '#eaff8a', 12);
  if (lockOn === m) lockOn = null;
  if (m.cfg.land) { LANDFOE?.onKill(m); setTimeout(() => dropMonster(m), 1500); return; } // the Sendlands: the server pays, the spawn manager refills
  const [g0, g1] = m.cfg.coins;
  spawnDrop({ kind: 'coins', amount: g0 + Math.floor(Math.random() * (g1 - g0 + 1)) }, m.x, m.z);
  reportKill(m);
  const before = 1 + Math.floor(field.xp / 100);
  field.xp += m.cfg.xp;
  field.kills += 1;
  saveField();
  floatText(m.x, 1.8, m.z, `+${m.cfg.xp} XP`, '#ffe066');
  if (1 + Math.floor(field.xp / 100) > before) { floatText(P.x, 2, P.z, 'LEVEL UP!', '#7ae0ff'); sfx('levelup'); }
  updateHud();
  setTimeout(() => { const i = monsters.indexOf(m); if (i >= 0) monsters.splice(i, 1); spawnMonster(m.entry); }, m.cfg.respawn || 12000 + Math.random() * 6000);
}
// Monster drops are the server's roll for a signed-in player (rate-limited by respawn and daily caps);
// a guest earns none. The drop lands where the monster fell; walking over it shows it in the bag.
let guestLootHint = false;
function reportKill(m) {
  if (!SIGNED || !ME.online) {
    if (!guestLootHint && !SIGNED) { guestLootHint = true; chatLine('', "Monster loot is for signed-in heroes: sign in at Sendy Universe to earn it.", true); }
    return;
  }
  const x = m.x, z = m.z;
  REALM.kill(m.type, AREA || 'fields').then((r) => {
    if (r && r.loot) latestLoot = { ...r.loot };
    if (r && r.drop && LOOT[r.drop]) spawnDrop({ kind: 'item', id: r.drop, amount: 1 }, x, z);
    else if (r && r.loot) { matLoot = latestLoot; renderBag(); }
  }, () => {});
}
/* The giants' moves. Both are telegraphed, so they can be read and dodged:
   Grak stops, raises both fists while a red ring fills in round him, then slams; anyone still
   inside the ring and on the ground takes a big hit. The Queen stops and crouches, then lunges
   straight at where you stood; her body hurts on contact, so sidestep. */
function golemMoves(mo, v, dt, dist, tt) {
  const c = mo.cfg.slam, now = performance.now();
  mo.cd = (mo.cd || 0) - dt;
  if (mo.slamAt === undefined && !fainted && !smokedNow() && mo.cd <= 0 && dist < c.range * 0.9) {
    mo.slamAt = now + c.tell * 1000; mo.cd = c.cd;
    floatText(mo.x, (mo.cfg.tag || 3) + 0.5, mo.z, '!', '#ff5a3a', 'heavy'); // a warning you can't miss
    sfx('tell');
  }
  const wind = mo.slamAt === undefined ? 0 : clamp(1 - (mo.slamAt - now) / (c.tell * 1000), 0, 1);
  v.ring.position.set(mo.x, 0.04, mo.z);
  v.disc.position.set(mo.x, 0.035, mo.z);
  v.ring.scale.setScalar(c.range);
  v.disc.scale.setScalar(c.range * wind);
  // the ring pulses faster as the slam comes, and the fill turns from amber to red
  v.ring.material.opacity = wind ? 0.55 + 0.45 * Math.abs(Math.sin(now / (wind > 0.7 ? 45 : 110))) : 0;
  v.disc.material.opacity = wind ? 0.25 + wind * 0.3 : 0;
  if (wind && v.disc.material.color) v.disc.material.color.setHSL(0.09 * (1 - wind), 1, 0.5);
  const walk = Math.hypot(mo.vx || 0, mo.vz || 0) > 0.05 || dist < mo.cfg.aggro ? Math.sin(tt * 3) : 0;
  v.body.rotation.z = walk * 0.04;
  v.arms.forEach((a, i) => { a.rotation.x = wind ? -2.6 * wind : (i ? 1 : -1) * walk * 0.35; });
  if (mo.slamAt !== undefined && now >= mo.slamAt) {
    mo.slamAt = undefined;
    shake = Math.max(shake, 0.35);
    sfx('slam');
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; burst(mo.x + Math.cos(a) * c.range * 0.8, 0.3, mo.z + Math.sin(a) * c.range * 0.8, i % 2 ? '#7ae0ff' : '#8a80a0', 4); }
    const px = P.x - mo.x, pz = P.z - mo.z, d = Math.hypot(px, pz) || 1;
    if (!fainted && inv <= 0 && d < c.range && P.y < 0.5) hurtPlayer({ cfg: { dmg: c.dmg } }, px, pz, d);
  }
}
function queenMoves(mo, v, dt, dx, dz, dist, tt) {
  const c = mo.cfg.lunge, now = performance.now();
  mo.cd = (mo.cd || 0) - dt;
  if (mo.lungeAt === undefined && !(mo.dash > 0) && !fainted && !smokedNow() && mo.cd <= 0 && dist > c.near && dist < c.far) {
    mo.lungeAt = now + c.tell * 1000;
    mo.cd = c.cd;
    mo.face = Math.atan2(dx, dz);
    floatText(mo.x, (mo.cfg.tag || 2.6) + 0.5, mo.z, '!', '#ff5a3a', 'heavy');
    sfx('tell');
  }
  const crouch = mo.lungeAt === undefined ? 0 : clamp(1 - (mo.lungeAt - now) / (c.tell * 1000), 0, 1);
  // her lane: a red strip on the floor down the line she is about to run, so you know which way to step
  if (!v.lane) {
    v.lane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ff3a3a', transparent: true, opacity: 0, depthWrite: false }));
    v.lane.rotation.x = -Math.PI / 2;
    scene.add(v.lane);
  }
  const laneLen = c.speed * c.time + 1.5;
  v.lane.visible = crouch > 0;
  if (crouch > 0) {
    v.lane.position.set(mo.x + Math.sin(mo.face) * laneLen / 2, 0.04, mo.z + Math.cos(mo.face) * laneLen / 2);
    v.lane.rotation.z = mo.face; // around the floor's normal, after the plane is laid flat
    v.lane.scale.set(1.4, laneLen * crouch, 1);
    v.lane.material.opacity = 0.2 + 0.35 * Math.abs(Math.sin(now / (crouch > 0.7 ? 45 : 100)));
  }
  if (mo.lungeAt !== undefined && now >= mo.lungeAt) { // go: straight at where you were when she crouched
    mo.lungeAt = undefined;
    mo.dash = c.time;
    mo.dashX = Math.sin(mo.face) * c.speed;
    mo.dashZ = Math.cos(mo.face) * c.speed;
  }
  const moving = mo.dash > 0 || dist < mo.cfg.aggro;
  v.body.position.y = -crouch * 0.35 + (moving ? Math.abs(Math.sin(tt * 9)) * 0.06 : 0);
  v.legs.forEach((l) => { l.hip.rotation.y = l.base + (moving ? Math.sin(tt * (mo.dash > 0 ? 22 : 11) + l.i * 1.6 + (l.s > 0 ? Math.PI : 0)) * 0.3 : 0); });
}
/* Phoenix Ward (Phoenix Plate): the first hit you take after 10 seconds without being hit does
   nothing. A golden ring circles you while it's ready; any hit, warded or not, restarts the clock. */
const WARD_MS = 10000;
let wardReady = true, lastHitAt = -1e9;
const hasWard = () => gear('body') === 'phoenix_plate';
const wardRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 40),
  new THREE.MeshBasicMaterial({ color: '#ffcf3a', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
wardRing.rotation.x = Math.PI / 2;
scene.add(wardRing);
function wardBlocks() { // call when a hit lands on you: true if the ward ate it
  const ready = hasWard() && wardReady;
  lastHitAt = performance.now();
  if (!ready) return false;
  wardReady = false;
  floatText(P.x, 2, P.z, 'Warded!', '#ffcf3a');
  burst(P.x, 1.1, P.z, '#ffcf3a', 18);
  burst(P.x, 1.1, P.z, '#ff7a1a', 8);
  return true;
}
function updateWard(t) {
  const on = hasWard();
  if (on && !wardReady && performance.now() - lastHitAt > WARD_MS) { wardReady = true; burst(P.x, 0.6, P.z, '#ffcf3a', 8); }
  wardRing.visible = on && wardReady && !fainted;
  if (wardRing.visible) { wardRing.position.set(P.x, P.y + 0.75 + Math.sin(t * 2.5) * 0.08, P.z); wardRing.rotation.z = t * 1.5; wardRing.material.opacity = 0.5 + Math.sin(t * 4) * 0.2; }
  $('wardIcon').hidden = !(on && wardReady);
}
/* Every monster hit on you comes through here (contact, the giants' moves, the Sendlands' strikes and shots).
   o: { dmg, element, kb (impulse), kind, unblockable, projectile }. Returns what happened: 'safe', 'dodge',
   'reflect', 'parry', 'ward', 'block', 'broken' (your guard gave way) or 'hit'. */
let cheatAt = -1e9;
function hurtPlayer(m, dx, dz, dist, o = {}) {
  if (inSafe(P.x, P.z) || (LANDFOE && LANDFOE.safe(P.x, P.z))) return 'safe'; // nothing reaches you in the safe camp, or inside the Citadel
  const now = performance.now();
  if (dodging()) { if (CM.perfectDodge(roll.at, now, RULES.perfectDodgeMs)) perfectDodge(now); return 'dodge'; } // rolled clean through it
  if (o.projectile && parrying()) { // the mirror shield sends a shot back at whoever threw it
    floatText(P.x, 2, P.z, 'Reflected!', '#cfefff');
    if (m.x !== undefined) shootAt(m.x, m.z);
    return 'reflect';
  }
  const raw = o.dmg ?? m.dmg ?? m.cfg.dmg;
  const grade = o.unblockable ? null : CM.parryGrade(guard.at, now, { parryMs: parryMs(), guardUntil: guard.until });
  if (grade === 'perfect') { // the first moment of a block: a parry. Nothing gets through, they reel, and you riposte
    inv = 0.5;
    hitStop = Math.max(hitStop, 0.09);
    shake = Math.max(shake, 0.1);
    floatText(P.x, 2.1, P.z, 'Parry!', '#cfefff', 'heavy');
    burst(P.x + dx / dist * -0.5, 1, P.z + dz / dist * -0.5, '#cfefff', 14);
    sfx('parry');
    if (m.x !== undefined) {
      if (m.dmgLog) m.dmgLog.blocked += raw;
      m.parried = (m.parried || 0) + 1;
      riposte.m = m; riposte.until = now + 1800;
      if (!o.projectile || dist < 3) {
        const r = CM.postureHit(m.posture || 0, CM.postureGain('parry', massOf(m)), postureMaxOf(m));
        m.posture = r.value; m.postAt = now;
        if (r.broken) breakPosture(m, now);
        else if (!m.cfg.giant) { m.stagger = Math.max(m.stagger || 0, now + 900); LANDFOE?.interrupt?.(m); }
        shove(m, -dx / dist, -dz / dist, 6); // a half step back: close enough to riposte
      }
    }
    return 'parry';
  }
  if (wardBlocks()) { inv = 0.9; return 'ward'; }
  let dmg = A.land ? CM.damage(raw, statNow('def'), { element: o.element }) : Math.max(1, Math.round(raw * 50 / (50 + stats.def)));
  let res = 'hit';
  if (grade === 'block' && stamina >= blockCost()) { // a block takes most of it, for stamina and posture
    const full = dmg;
    dmg = Math.max(1, Math.ceil(dmg * 0.3));
    stamina -= blockCost(); staminaAt = now;
    if (m.dmgLog) m.dmgLog.blocked += full - dmg;
    const r = CM.postureHit(pose.v, CM.blockPosture(full, stats.hp), postureMaxMe());
    pose.v = r.value; pose.at = now;
    if (r.broken) { guardBreak(now); dmg = Math.ceil(full * 0.6); res = 'broken'; } else { res = 'block'; sfx('block'); }
  } else sfx('hurt', dmg / stats.hp * 3);
  hp = Math.max(0, hp - dmg);
  if (hp <= 0 && tal('cheatDeath') && now - cheatAt > 3600000) { hp = 1; cheatAt = now; floatText(P.x, 2.4, P.z, 'Unyielding!', '#ffe14a', 'heavy'); }
  inv = 0.9;
  const push = 9.4 * (o.kb ? clamp(o.kb / 9, 0.6, 2.2) : 1); // a heavier blow throws you further
  pkb = { x: dx / dist * push, z: dz / dist * push, t: 0.16 };
  shake = Math.max(shake, 0.12 + Math.min(0.25, dmg / stats.hp));
  hurtFlash(dmg / stats.hp);
  combo.n = 0; hold.on = false;
  floatText(P.x, 1.5, P.z, `-${dmg}`, '#ff6b6b');
  hero.hurt();
  updateHud();
  if (hp <= 0) faint();
  return res;
}
function faint() {
  if (LANDDEATH) { LANDDEATH.fall(); return; } // the Sendlands: you fall where you stand and wake at the Shrine of Return
  fainted = true;
  floatText(P.x, 2, P.z, 'You fainted...', '#ffffff');
  const fade = document.getElementById('fade');
  fade.style.opacity = 1;
  setTimeout(() => {
    P.x = START.x + 0.5; P.z = START.y + 0.75;
    hp = stats.hp; inv = 1.5; fainted = false;
    updateHud();
    fade.style.opacity = 0;
  }, 750);
}

// Drops pop out of the monster, bounce, then hover until walked over.
const COIN_GEO = new THREE.CylinderGeometry(0.2, 0.2, 0.06, 18), GEM_GEO = new THREE.OctahedronGeometry(0.18, 0);
const COIN_MAT = toon({ color: '#ffcf3a', emissive: '#a86a00' });
function spawnDrop(d, x, z) {
  const mesh = d.kind === 'coins'
    ? new THREE.Mesh(COIN_GEO, COIN_MAT)
    : new THREE.Mesh(GEM_GEO, toon({ color: LOOT[d.id].color, emissive: LOOT[d.id].color, emissiveIntensity: 0.35, flatShading: true }));
  if (d.kind === 'coins') mesh.rotation.x = Math.PI / 2;
  mesh.castShadow = true;
  mesh.position.set(x, 0.6, z);
  scene.add(mesh);
  const a = Math.random() * Math.PI * 2;
  Object.assign(d, { mesh, x, z, y: 0.6, vx: Math.cos(a) * 1.2, vz: Math.sin(a) * 1.2, vy: 3.5, born: performance.now(), ready: false, taken: 0 });
  drops.push(d);
}
function collect(d) {
  d.taken = 0.001;
  sfx(d.kind === 'coins' ? 'coin' : 'found');
  if (d.kind === 'coins') { field.coins += d.amount; floatText(P.x, 1.6, P.z, `+${d.amount} coins`, '#ffd34a'); }
  else { // the server already counted it: the bag now shows its loot
    if (SIGNED) matLoot = latestLoot; else field.bag[d.id] = (field.bag[d.id] || 0) + d.amount;
    floatText(P.x, 1.6, P.z, `+1 ${LOOT[d.id].name}`, '#ffffff');
  }
  saveField();
  updateHud();
  renderBag();
  hero.emote('happy', 0.7);
}

/* ---------- HUD ---------- */
const $ = (id) => document.getElementById(id);
$('areaTitle').textContent = A.title;
$('miniLabel').textContent = MINE ? `${FLOORS[AREA].code} \u00B7 ${FLOORS[AREA].name}` : A.title.replace('Kingdom ', 'The ');
if (MINE) {
  const f = FLOORS[AREA], deepest = !BELOW[AREA];
  $('floorBadge').innerHTML = `${f.code}<small>${deepest ? 'DEEPEST' : f.depth ? 'UNDERGROUND' : 'THE LAIR'}</small>`;
  $('floorBadge').hidden = false;
}
// one bar per giant on this floor; they stay up (greyed) while a giant is down, so you know it comes back
const bossBars = new Map();
function updateBossBars() {
  const giants = monsters.filter((m) => m.cfg.giant && (!A.land || (!m.dead && Math.hypot(m.x - P.x, m.z - P.z) < 30)));
  $('bosses').hidden = !giants.length;
  if (A.land) for (const [k, row] of bossBars) row.hidden = !giants.some((m) => m.type === k);
  for (const m of giants) {
    let row = bossBars.get(m.type);
    if (!row) {
      row = document.createElement('div');
      row.className = `boss ${m.type}`;
      row.innerHTML = `<b>${m.cfg.name} <em></em></b><div class="bar"><i></i></div>`;
      if (m.cfg.land) row.querySelector('i').style.background = 'linear-gradient(#ffffff, #b6beac)';
      $('bosses').appendChild(row);
      bossBars.set(m.type, row);
    }
    const hpNow = m.dead ? 0 : Math.max(0, Math.round(m.hp)), top = m.mhp || m.cfg.hp, ph = m.ai && m.ai.phase ? ` \u00B7 phase ${m.ai.phase + 1}` : '';
    row.classList.toggle('down', !!m.dead);
    row.querySelector('em').textContent = m.dead ? 'Defeated' : `${hpNow} / ${top}${ph}`;
    row.querySelector('i').style.width = `${(hpNow / top) * 100}%`;
  }
}
document.title = A.title === 'Kingdom Realm' ? 'Kingdom Realm \u00B7 Sendy Universe' : `${A.title} \u00B7 Kingdom Realm \u00B7 Sendy Universe`;
function updateHud() {
  const lvl = 1 + Math.floor(field.xp / 100);
  $('hpFill').style.width = `${(hp / stats.hp) * 100}%`;
  $('hpText').textContent = `HP ${hp} / ${stats.hp}`;
  $('lvText').textContent = `Lv ${lvl}`;
  $('xpText').textContent = `${field.xp % 100}/100 XP`;
  $('goldText').textContent = REALM.fmt(field.coins);
  $('killText').textContent = field.kills;
}
/* ---------- Gear: the Armoury ----------
   The same screen you dress your hero in before you play (the hub's Armoury). The page may not
   frame another, so Gear goes there with ?back= and the Armoury's Back returns here; the save
   goes first so nothing is lost on the way. */
function openArmory() {
  if (leaving) return;
  exitLock();
  saveField();
  REALM.flush();
  goTo(REALM.HUB, { view: 'armory', back: { path: location.pathname, state: { from: REALM.here.from, plot: REALM.here.plot } } });
}

function toggleBag(open) {
  const panel = $('bagPanel');
  const was = panel.hidden;
  panel.hidden = open === undefined ? !panel.hidden : !open;
  if (was !== panel.hidden) sfx(panel.hidden ? 'close' : 'open');
  if (!panel.hidden) renderBag();
}
function renderBag() {
  $('bagGold').innerHTML = `<span class="emo">${COIN}</span>${REALM.fmt(field.coins)} coins`;
  const bag = Object.entries(field.bag).filter(([id]) => !SIGNED || !isMaterial(id));
  if (SIGNED) for (const [id, n] of Object.entries(matLoot)) if (LOOT[id]) bag.push([id, n]);
  const items = bag.filter(([id, n]) => (LOOT[id] || CONSUMABLES[id] || FARM_ITEMS[id]) && n > 0);
  $('bagGrid').innerHTML = items.length
    ? items.map(([id, n]) => CONSUMABLES[id]
      ? `<div class="bag-item use" data-use="${id}" title="Click to use"><span class="emo">${CONSUMABLES[id].emoji}</span><span>${CONSUMABLES[id].name}</span><b>x${n}</b></div>`
      : FARM_ITEMS[id] ? `<div class="bag-item"><span class="emo">${FARM_ITEMS[id].emoji}</span><span>${FARM_ITEMS[id].name}</span><b>x${n}</b></div>`
      : `<div class="bag-item"><span class="emo">${LOOT[id].emoji}</span><span>${LOOT[id].name}</span><b>x${n}</b></div>`).join('')
    : '<p class="bag-empty">Your bag is empty. Defeat monsters to collect their drops.</p>';
  renderBank();
}
// Loot the server keeps for a signed-in player goes on-chain when they bank it (the operator's
// realmGrant, up to today's on-chain caps); what is already on-chain is listed under it.
let banking = false;
function renderBank() {
  let el = $('bagBank');
  if (!el) { el = document.createElement('div'); el.id = 'bagBank'; el.className = 'bag-bank'; $('bagPanel').appendChild(el); }
  if (!SIGNED) { el.innerHTML = `<a href="${REALM.UNIVERSE}">Sign in at Sendy Universe</a> to earn monster loot and bank it on-chain.`; return; }
  const any = Object.values(matLoot).some((n) => n > 0);
  const held = Object.entries(ME.held || {}).filter(([id, n]) => LOOT[id] && n > 0).map(([id, n]) => `${n} ${LOOT[id].name}`).join(', ');
  el.innerHTML = `<button type="button" id="bankBtn" data-tip="Save your loot to your wallet on-chain" ${any && !banking ? '' : 'disabled'}>${banking ? 'Banking\u2026' : '\u26D3 Bank loot on-chain'}</button>`
    + `<small>${held ? 'On-chain: ' + held : 'Nothing on-chain yet.'}</small>`;
}
async function bankLoot() {
  if (banking || !SIGNED) return;
  banking = true; renderBank();
  try {
    const r = await REALM.claim();
    const got = Object.entries(r.granted || {}).filter(([, n]) => n > 0);
    for (const [id, n] of got) { matLoot[id] = Math.max(0, (matLoot[id] || 0) - n); ME.held[id] = (ME.held[id] || 0) + n; }
    latestLoot = matLoot;
    toast(got.length ? `Banked ${got.map(([id, n]) => `${n} ${nameOf(id)}`).join(', ')} on-chain` : "Today's on-chain caps are full: bank again tomorrow");
  } catch (e) { toast(e.message); }
  banking = false;
  renderBag();
}
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#bankBtn')) bankLoot(); });

// Round minimap that turns with the camera (view direction is always up).
const miniStatic = ART ? ART.minimap(MINI) : (() => {
  const c = canvasOf(MAP_W * MINI, MAP_H * MINI), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  const k = MINI / (S * T);
  groundChunks.forEach((ch) => x.drawImage(ch.canvas, ch.x * k, ch.y * k, ch.canvas.width * k, ch.canvas.height * k));
  const colors = { bush: '#2f8f33', boulder: '#a49ad6', crystal: '#7ac8ff', fence: '#e0a060', log: '#8a4a2c', stump_tall: '#8a4a2c', stump_short: '#8a4a2c', palm: '#3fcf4a',
    fountain: '#5ab4ff', lamp: '#ffe56a', crystal_pad: '#b45aff' };
  placed.forEach((m) => {
    if (/ship|sloop|rowboat|buoy/.test(m.key)) return;
    const tree = m.key.startsWith('tree'), building = /house|tavern|lighthouse|cave|shop|armoury|hall/.test(m.key);
    x.fillStyle = building ? '#ffffff' : tree ? (m.key === 'tree_pine' ? '#1f7a3c' : '#2f9a34') : colors[m.key] || '#c88a52';
    const inset = tree ? 1 : 0;
    x.fillRect(m.tx * MINI + inset, m.ty * MINI + inset, m.w * MINI - inset * 2, m.h * MINI - inset * 2);
  });
  return c;
})();
const mctx = $('minimap').getContext('2d');
function drawMinimap(now) {
  const W = 240, Z = 1.35;
  mctx.clearRect(0, 0, W, W);
  mctx.save();
  mctx.beginPath(); mctx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2); mctx.clip();
  mctx.fillStyle = OUTDOOR ? '#2f6cc0' : '#1a1428'; mctx.fillRect(0, 0, W, W);
  mctx.translate(W / 2, W / 2);
  mctx.rotate(camYaw);
  mctx.scale(Z, Z);
  mctx.translate(-P.x * MINI, -P.z * MINI);
  mctx.drawImage(miniStatic, 0, 0);
  for (const m of monsters) {
    if (m.dead) continue;
    mctx.fillStyle = m.cfg.big ? '#c06aff' : '#ff9a2a';
    mctx.beginPath(); mctx.arc(m.x * MINI, m.z * MINI, m.cfg.big ? 3 : 2, 0, Math.PI * 2); mctx.fill();
  }
  for (const l of LADDERS) { // an orange tile with an arrow, kept upright as the map turns
    mctx.save();
    mctx.translate((l.x + 0.5) * MINI, (l.y + 0.5) * MINI);
    mctx.rotate(-camYaw);
    mctx.fillStyle = '#ffb02e'; mctx.fillRect(-5, -5, 10, 10);
    mctx.fillStyle = '#3a1a00'; mctx.beginPath();
    if (l.dir === 'up') { mctx.moveTo(0, -3.5); mctx.lineTo(3.5, 2.5); mctx.lineTo(-3.5, 2.5); } else { mctx.moveTo(0, 3.5); mctx.lineTo(3.5, -2.5); mctx.lineTo(-3.5, -2.5); }
    mctx.fill();
    mctx.restore();
  }
  mctx.fillStyle = '#5ab4ff'; mctx.strokeStyle = '#ffffff'; mctx.lineWidth = 1;
  for (const g of ghosts.values()) { mctx.beginPath(); mctx.arc(g.x * MINI, g.z * MINI, 3, 0, Math.PI * 2); mctx.fill(); mctx.stroke(); }
  mctx.translate(P.x * MINI, P.z * MINI);
  mctx.rotate(Math.atan2(Math.cos(P.heading), Math.sin(P.heading)));
  mctx.fillStyle = Math.floor(now / 350) % 2 ? '#c8ff2e' : '#ffffff';
  mctx.strokeStyle = '#1a0a20'; mctx.lineWidth = 1.2;
  mctx.beginPath(); mctx.moveTo(6, 0); mctx.lineTo(-4, -4.5); mctx.lineTo(-2, 0); mctx.lineTo(-4, 4.5); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
}

/* ---------- multiplayer: everyone on the same map sees each other, plus chat ----------
   The realm socket (realm.js REALM.channel: /api/rh/realm?room=…), one room per area. Each client
   sends its position a few times a second while moving (and a ping every 3 s); others ease toward
   it, so their heroes walk and turn smoothly. The server stamps every frame with the sender's
   real id and name; a guest receives but sends nothing. */
const MP_ROOM = A.land ? 'citadel' : UNDER ? AREA : CLUB ? `clubhouse-${PLOT_Q}` : PIT ? 'arena' : INDOOR ? AREA : 'world'; // the Sendlands: room citadel (the server checks its PvP)
const mp = { id: null, live: false, last: 0, sent: null, atk: 0, atkL: 0 };
mp.name = (SIGNED && ME.name) || (charData && charData.name && charData.name.trim()) || 'Guest';
const ghosts = new Map();
let chatOpen = false;
const NAME_COLORS = ['#6ac86a', '#6a9ef0', '#f0a06a', '#f06a9e', '#6af0e0', '#c86af0', '#f0f06a', '#f06a6a'];
const nameColor = (n) => NAME_COLORS[Math.abs([...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)) % NAME_COLORS.length];
const myBubble = { el: null, until: 0 };
function addBubble(holder, msg) {
  if (!holder.el) { holder.el = document.createElement('div'); holder.el.className = 'bubble'; labelsEl.appendChild(holder.el); }
  holder.el.textContent = msg;
  holder.el.style.opacity = 1;
  holder.until = performance.now() + 6000;
}
function chatLine(name, msg, sys) {
  const el = document.createElement('div');
  el.className = 'chat-msg' + (sys ? ' sys' : '');
  // names and words from other players only ever go in as text
  if (sys) el.textContent = String(msg);
  else {
    const b = document.createElement('b');
    b.style.color = nameColor(String(name));
    b.textContent = `${name}:`;
    el.append(b, ` ${msg}`);
  }
  const log = $('chatLog');
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  while (log.children.length > 30) log.firstChild.remove();
  setTimeout(() => el.classList.add('fading'), 25000);
  setTimeout(() => el.remove(), 30000);
}
function myState() {
  return { id: mp.id, name: mp.name, char: charData, room: MP_ROOM, x: +P.x.toFixed(2), z: +P.z.toFixed(2), y: +P.y.toFixed(2), h: +P.heading.toFixed(2), atk: mp.atk, atkL: mp.atkL, hp, mhp: stats.hp, air: P.y > groundAt(P.x, P.z, P.y) + 0.02, hid: smokedNow() };
}
function addGhost(d) {
  if (d.id === mp.id || d.room !== MP_ROOM) return null;
  let g = ghosts.get(d.id);
  if (!g) {
    const tag = document.createElement('div');
    tag.className = PIT ? 'tag player foe' : 'tag player';
    tag.textContent = String(d.name || 'Wanderer');
    if (PIT) { const bar = document.createElement('div'); bar.className = 'thp'; bar.appendChild(document.createElement('i')); tag.appendChild(bar); }
    labelsEl.appendChild(tag);
    g = { id: d.id, name: d.name || 'Wanderer', hero: makeHero(d.char || DEFAULT_CHAR), tag, bubble: { el: null, until: 0 }, x: d.x, z: d.z, y: 0, h: d.h || 0, tx: d.x, tz: d.z, ty: 0, th: d.h || 0, atk: -1, atkSeen: d.atk || 0, atkL: -1, atkLSeen: d.atkL || 0 };
    g.bar = tag.querySelector('.thp i');
    g.hero.root.position.set(d.x, 0, d.z); // start in place: the hero's springs read speed from how far the root moves
    ghosts.set(d.id, g);
    chatLine('', `${g.name} is here`, true);
  }
  return g;
}
function removeGhost(id) {
  const g = ghosts.get(id);
  if (!g) return;
  scene.remove(g.hero.root);
  g.tag.remove();
  if (g.bubble.el) g.bubble.el.remove();
  ghosts.delete(id);
}
function onState(d) {
  const g = addGhost(d);
  if (!g) { if (ghosts.has(d.id)) removeGhost(d.id); return; } // they walked into another room
  Object.assign(g, { tx: d.x, tz: d.z, ty: d.y || 0, th: d.h || 0, air: !!d.air, hid: !!d.hid, seen: performance.now() });
  if (d.hp !== undefined) { g.hp = d.hp; g.mhp = d.mhp; }
  if (d.atk && d.atk !== g.atkSeen) { g.atkSeen = d.atk; g.atk = 0; }
  if (d.atkL && d.atkL !== g.atkLSeen) { g.atkLSeen = d.atkL; g.atkL = 0; }
}
if (ME.online && !new URLSearchParams(location.search).has('nomp')) {
  mp.channel = REALM.channel(MP_ROOM);
  mp.channel
    .on('broadcast', { event: 'join' }, ({ payload }) => {
      const known = ghosts.has(payload.id);
      onState(payload);
      if (!known && payload.room === MP_ROOM) mp.channel.send({ type: 'broadcast', event: 'move', payload: myState() }); // say hi back
      if (!known) sendFarm(); // and show them my plot
    })
    .on('broadcast', { event: 'move' }, ({ payload }) => onState(payload))
    .on('broadcast', { event: 'leave' }, ({ payload }) => { const g = ghosts.get(payload.id); if (g) chatLine('', `${g.name} left`, true); removeGhost(payload.id); })
    .on('broadcast', { event: 'farm' }, ({ payload }) => onFarm(payload))
    .on('broadcast', { event: 'smash' }, ({ payload }) => {
      const v = HAZ.views.get(payload.n);
      if (v && v.e.kind === 'crate' && v.fired && !v.pickup) { v.hp = 0; openCrate(v); }
    })
    .on('broadcast', { event: 'claim' }, ({ payload }) => {
      const v = HAZ.views.get(payload.n);
      if (!v || v.e.kind !== 'crate' || !v.fired) return;
      if (!v.pickup) openCrate(v); // they got there before we even saw it break
      claimPickup(v, payload.id);
      v.pickup.visible = false;
    })
    .on('broadcast', { event: 'tomato' }, ({ payload }) => {
      if (!PIT || payload.id === mp.id) return; // the channel is global, the pit is not
      spawnTomato({ x: payload.fx, y: payload.fy, z: payload.fz }, { x: payload.tx, y: payload.ty, z: payload.tz });
    })
    .on('broadcast', { event: 'hit' }, ({ payload }) => onHit(payload))
    .on('broadcast', { event: 'ouch' }, ({ payload }) => onOuch(payload))
    .on('broadcast', { event: 'ko' }, ({ payload }) => onKo(payload))
    .on('broadcast', { event: 'chat' }, ({ payload }) => {
      chatLine(payload.name, payload.msg);
      const g = ghosts.get(payload.id);
      if (g) addBubble(g.bubble, payload.msg);
    })
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') { mp.live = false; return; }
      mp.id = mp.channel.id; // the server's id and name for this player
      if (mp.channel.name) mp.name = mp.channel.name;
      mp.live = true;
      mp.channel.send({ type: 'broadcast', event: 'join', payload: myState() });
      sendFarm();
    });
  // keep-alive on a timer, so a player whose tab is in the background (no frames) doesn't vanish
  setInterval(() => { if (mp.live && performance.now() - mp.last > 3000) { mp.channel.send({ type: 'broadcast', event: 'move', payload: myState() }); mp.last = performance.now(); } }, 3000);
}
function sendChat() {
  const txt = $('chatIn').value.trim().slice(0, 200);
  $('chatIn').value = '';
  if (!txt) return;
  if (txt.startsWith('/') && farmCommand(txt)) return;
  if (!SIGNED) { chatLine('', "Guests read along: sign in at Sendy Universe to chat.", true); return; }
  if (mp.live) mp.channel.send({ type: 'broadcast', event: 'chat', payload: { id: mp.id, name: mp.name, msg: txt } });
  chatLine(mp.name, txt);
  addBubble(myBubble, txt);
}
function openChat() {
  exitLock();
  chatOpen = true;
  for (const k in keys) keys[k] = false; // stop walking while typing
  $('chatRow').hidden = false;
  $('chatIn').focus();
}
function closeChat() {
  chatOpen = false;
  $('chatRow').hidden = true;
  $('chatIn').blur();
}
$('chatIn').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { e.preventDefault(); sendChat(); closeChat(); }
  if (e.key === 'Escape') closeChat();
});
$('chatSend').addEventListener('click', () => { sendChat(); closeChat(); });
$('chatBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); chatOpen ? closeChat() : openChat(); });
canvas.addEventListener('pointerdown', () => { if (chatOpen) closeChat(); });

function updateMultiplayer(dt, now) {
  if (mp.live) {
    const st = myState(), prev = mp.sent;
    /* Every frame goes to everyone in the room, so movement goes out at most 4 times a second
       (other players are eased toward each update, so it still looks smooth), only when it has
       moved or turned enough to see, and an attack or a smoke bomb goes out at once. */
    const acted = !prev || st.atk !== prev.atk || st.atkL !== prev.atkL || st.hid !== prev.hid;
    const moved = !prev || Math.hypot(st.x - prev.x, st.z - prev.z) > 0.15 || Math.abs(st.y - prev.y) > 0.15 || Math.abs(wrapAngle(st.h - prev.h)) > 0.17;
    if (acted || (moved && now - mp.last > 250)) { mp.channel.send({ type: 'broadcast', event: 'move', payload: st }); mp.sent = st; mp.last = now; }
  }
  for (const g of ghosts.values()) {
    if (now - (g.seen || now) > 15000) { removeGhost(g.id); continue; }
    g.x = damp(g.x, g.tx, 10, dt); g.z = damp(g.z, g.tz, 10, dt); g.y = damp(g.y, g.ty, 14, dt);
    g.h += wrapAngle(g.th - g.h) * Math.min(1, dt * 12);
    if (g.atk >= 0) { g.atk += dt / 0.38; if (g.atk >= 1) g.atk = -1; }
    if (g.atkL >= 0) { g.atkL += dt / 0.38; if (g.atkL >= 1) g.atkL = -1; }
    g.hero.root.position.set(g.x, g.y, g.z);
    g.hero.root.rotation.y = g.h;
    g.hero.root.visible = !g.dead && !g.hid; // a smoke bomb hides them, tag and all
    if (g.bar && g.mhp) g.bar.style.width = `${Math.max(0, g.hp / g.mhp) * 100}%`;
    g.hero.update(dt, { atk: g.atk, atkL: g.atkL, air: g.air });
    const near = !g.dead && !g.hid && Math.hypot(g.x - P.x, g.z - P.z) < 30, pos = near ? toScreen(g.x, HERO_H + 0.35 + g.y, g.z) : null;
    g.tag.hidden = !pos;
    if (pos) g.tag.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
    placeBubble(g.bubble, near ? toScreen(g.x, HERO_H + 0.95 + g.y, g.z) : null, now);
  }
  placeBubble(myBubble, firstPerson ? null : toScreen(P.x, HERO_H + 0.6 + P.y, P.z), now);
  const n = 1 + [...ghosts.values()].length;
  if (PIT) {
    const inPit = STANDS ? [...ghosts.values()].filter((g) => g.y <= 2).length : n;
    const k = `⚔ ${arena.kills} kill${arena.kills === 1 ? '' : 's'}`, d = `☠ ${arena.deaths} death${arena.deaths === 1 ? '' : 's'}`, f = `${inPit} fighter${inPit === 1 ? '' : 's'}`;
    if (!STANDS && $('arenaK').textContent !== k) $('arenaK').textContent = k;
    if (!STANDS && $('arenaD').textContent !== d) $('arenaD').textContent = d;
    if ($('arenaN').textContent !== f) $('arenaN').textContent = f;
  }
  const txt = mp.live ? `${mp.channel.guest ? 'Watching as a guest' : mp.name} · Online here: ${n}` : mp.channel ? 'Connecting...' : 'Offline';
  if ($('mpText').textContent !== txt) $('mpText').textContent = txt;
}
function placeBubble(b, pos, now) {
  if (!b.el) return;
  const on = pos && now < b.until;
  b.el.hidden = !on;
  if (on) b.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
}

/* ---------- arena hazards ----------
   Entropy in the pit, and only in the pit. Every client reads the schedule off the clock
   (arena.js eventsNear), so two browsers raise the same fireball over the same patch of
   sand without talking to each other. Nothing here is broadcast: your own game decides a
   hazard hit you and then reports the damage through the ordinary `ouch` path, exactly
   like a sword hit. Every hazard shows itself on the sand for TELL_MS before it commits. */
const HAZ = { views: new Map(), pinned: null, offset: 0 };
const hazardNow = () => (HAZ.pinned !== null ? HAZ.pinned : Date.now() + HAZ.offset);
// Browser clocks drift, and a 2.5 s telegraph does not survive a five-second disagreement.
// One HEAD request at load gives a shared reference: every client's schedule is then read
// off the same wall clock. If it fails we keep the local clock, which is usually NTP-close.
if (ARENA || STANDS) {
  (async () => {
    try {
      const t0 = Date.now();
      const r = await fetch(REALM.HUB, { method: 'HEAD', cache: 'no-store' });
      const d = Date.parse(r.headers.get('date') || '');
      if (Number.isFinite(d)) HAZ.offset = d + (Date.now() - t0) / 2 - Date.now(); // half the round trip
    } catch (e) {}
  })();
}
const HZ_RING = new THREE.TorusGeometry(1, 0.055, 8, 40);
const HZ_DISC = new THREE.CircleGeometry(1, 36);
const HZ_BOX = new THREE.BoxGeometry(1, 1, 1);
const HZ_CONE = new THREE.ConeGeometry(1, 1, 6);
const flat = (m) => { m.rotation.x = -Math.PI / 2; return m; };
const basic = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });

let buff = null; // { id, stat, mul, until, from } — the crate prize, see claimPickup
const statNow = (k) => stats[k] * (buff && buff.stat === k && performance.now() < buff.until ? buff.mul : 1);
function buffNow() { return buff && performance.now() < buff.until ? buff : null; }

/* ---------- the player's side of the new gear ---------- */
const gear = (slot) => (charData && charData.equipment && charData.equipment[slot]) || null;
let chillUntil = 0, chillMul = 1;
function chill(slow) {
  chillUntil = performance.now() + slow.ms;
  chillMul = slow.mul;
  burst(P.x, 1, P.z, '#cfefff', 10);
  floatText(P.x, 2, P.z, 'Slowed!', '#9ae8ff');
}
const chilled = () => Math.max(0, (chillUntil - performance.now()) / 1000);
// how fast your legs go right now: quicksand and an ice hit both drag, the worse one wins
const legSpeed = () => Math.min(slowed() > 0 ? 0.35 : 1, chilled() > 0 ? chillMul : 1);
// mirror shield: ; raises it for a moment; anything magic that arrives meanwhile is sent back
let parryUntil = 0, parryReady = 0;
const parrying = () => performance.now() < parryUntil;
function parry() {
  const now = performance.now();
  if (now < parryReady) return;
  parryUntil = now + 450;
  parryReady = now + 1100;
  P.atkL = 0;
  burst(P.x + Math.sin(P.heading) * 0.5, 1.2, P.z + Math.cos(P.heading) * 0.5, '#cfefff', 10);
}
// smoke bomb: you vanish for a moment — other players can't see or target you, monsters lose you
let smokeUntil = 0, smokePuff = 0;
const smokedNow = () => performance.now() < smokeUntil;
function smoke(secs) {
  smokeUntil = performance.now() + secs * 1000;
  for (let k = 0; k < 3; k++) burst(P.x, 0.6 + k * 0.4, P.z, '#9a9aa8', 14);
  floatText(P.x, 2.2, P.z, 'Poof!', '#d0d0e0');
  if (mp.live) mp.channel.send({ type: 'broadcast', event: 'move', payload: myState() });
}
function useItem(id) {
  const c = CONSUMABLES[id];
  if (!c || !(field.bag[id] > 0)) return;
  if (c.smoke) {
    if (smokedNow()) return;
    field.bag[id] -= 1;
    smoke(c.smoke);
    saveField();
    renderBag();
    return;
  }
  drink(id);
}

function hazardHurt(power, weapon) {
  if (fainted || performance.now() < safeUntil || inSafe(P.x, P.z)) return;
  if (dodging()) return; // rolled clean through it
  if (wardBlocks()) return;
  const dmg = Math.max(1, Math.round(power * 50 / (50 + statNow('def'))));
  hp = Math.max(0, hp - dmg);
  hero.hurt();
  shake = 0.22;
  hurtFlash(dmg / stats.hp);
  sfx('hurt', dmg / stats.hp * 3);
  floatText(P.x, 1.5, P.z, `-${dmg}`, '#ff6b6b');
  updateHud();
  if (mp.live) mp.channel.send({ type: 'broadcast', event: 'ouch', payload: { id: mp.id, dmg, hp, mhp: stats.hp } });
  if (hp <= 0) knockedOut({ by: '', name: 'The arena', weapon, magic: false });
}

// how long the quicksand under your feet has left, or 0 when you are on dry sand
function slowed() {
  const t = hazardNow();
  for (const v of HAZ.views.values()) {
    if (!ARENA || v.e.kind !== 'quicksand' || !v.fired) continue;
    if (Math.hypot(P.x - v.e.x, P.z - v.e.z) < 3 && P.y < 0.6) return Math.max(0, (v.e.endMs - t) / 1000);
  }
  return 0;
}

function makeHazard(e) {
  const g = new THREE.Group();
  g.position.set(e.x, 0, e.z);
  scene.add(g);
  const v = { e, g, fired: false, late: false, parts: [], circles: [], light: null, pickup: null, hitOnce: false };
  const add = (mesh) => { g.add(mesh); v.parts.push(mesh); return mesh; };
  if (e.kind === 'fireball') {
    v.ring = add(flat(new THREE.Mesh(HZ_RING, basic('#ff5a3a', 0.9))));
    v.ring.scale.set(3, 3, 1);
    v.ring.position.y = 0.04;
    v.shadow = add(flat(new THREE.Mesh(HZ_DISC, basic('#1a1008', 0.45))));
    v.shadow.position.y = 0.03;
    v.rock = add(new THREE.Mesh(FB_GEO, basic('#ff8a2a')));
    v.rock.scale.setScalar(0.9);
  } else if (e.kind === 'quicksand') {
    v.disc = add(flat(new THREE.Mesh(HZ_DISC, basic('#6a4a22', 0.2))));
    v.disc.position.y = 0.035;
    v.disc.scale.setScalar(3);
  } else if (e.kind === 'boulder') {
    v.lane = add(flat(new THREE.Mesh(HZ_BOX, basic('#ff5a3a', 0.35))));
    v.lane.scale.set(2.4, ARENA_R * 2, 1);
    v.lane.rotation.z = e.angle; // same line the rock rolls along (see tickHazard)
    v.lane.position.y = 0.02;
    v.rock = add(new THREE.Mesh(FB_GEO, new THREE.MeshStandardMaterial({ color: '#8a847a', roughness: 0.9 })));
    v.rock.scale.setScalar(1.1);
    v.rock.visible = false;
  } else if (e.kind === 'spikes') {
    v.cracks = add(flat(new THREE.Mesh(HZ_DISC, basic('#3a2a16', 0.5))));
    v.cracks.position.y = 0.03;
    v.cracks.scale.setScalar(2.5);
    v.spikes = [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const a = (i / 7) * Math.PI * 2, r = i ? 1.5 : 0;
      const m = add(new THREE.Mesh(HZ_CONE, new THREE.MeshStandardMaterial({ color: '#b0aa9e', roughness: 0.8 })));
      m.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      m.scale.set(0.42, 1.7, 0.42);
      m.visible = false;
      return m;
    });
  } else if (e.kind === 'crate') {
    v.shadow = add(flat(new THREE.Mesh(HZ_DISC, basic('#1a1008', 0.4))));
    v.shadow.position.y = 0.03;
    v.shadow.scale.setScalar(1.1);
    v.crate = add(new THREE.Mesh(HZ_BOX, new THREE.MeshStandardMaterial({ color: '#b07a3a', roughness: 0.85 })));
    v.crate.scale.set(1.1, 1.1, 1.1);
    v.crate.visible = false;
    v.hp = 3;
  }
  return v;
}

function commitHazard(v) {
  const e = v.e, near = Math.hypot(P.x - e.x, P.z - e.z);
  if (e.kind === 'fireball') {
    for (const m of [v.ring, v.shadow, v.rock]) m.visible = false;
    burst(e.x, 0.6, e.z, '#ff8a2a', 18);
    burst(e.x, 0.6, e.z, '#fff4c0', 8);
    const b = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    b.position.set(e.x, 0.7, e.z);
    scene.add(b);
    blasts.push({ m: b, age: 0, r: 2.6 });
    const l = FB_LIGHTS.find((x) => !x.userData.busy);
    if (l) { l.userData.busy = true; v.light = l; l.color.set('#ff8a2a'); l.intensity = 9; l.position.set(e.x, 1.6, e.z); }
    if (ARENA && !v.late && near < 3 && P.y < 1.2) hazardHurt(30 * (near < 1.5 ? 1 : 0.5), 'falling fireball');
  } else if (e.kind === 'quicksand') {
    v.disc.material.opacity = 0.85;
  } else if (e.kind === 'boulder') {
    v.lane.material.opacity = 0.12;
    v.rock.visible = true;
  } else if (e.kind === 'spikes') {
    v.cracks.material.opacity = 0.25;
    for (const m of v.spikes) m.visible = true;
    v.circles = !ARENA ? [] : v.spikes
      .map((m) => [e.x + m.position.x, e.z + m.position.z, 0.45])
      .filter(([cx, cz, r]) => Math.hypot(P.x - cx, P.z - cz) > r + 0.28); // never close one around the player
    circles.push(...v.circles);
    if (ARENA && !v.late && near < 2.5 && P.y < 1.2) hazardHurt(18, 'stone spikes');
  } else if (e.kind === 'crate') {
    v.shadow.visible = false;
    v.crate.visible = true;
    v.crate.position.y = 0.55;
  }
}

function tickHazard(v, t, dt) {
  const e = v.e, prog = clamp((t - e.tellMs) / TELL_MS, 0, 1);
  if (t < e.fireMs) { // the tell
    if (e.kind === 'fireball') {
      v.rock.position.y = 20 * (1 - prog) + 0.7;
      v.shadow.scale.setScalar(1.2 + prog * 1.8);
      v.ring.scale.set(3, 3, 1);
      v.ring.material.opacity = 0.55 + 0.45 * Math.abs(Math.sin(t / 110));
    } else if (e.kind === 'quicksand') {
      v.disc.material.opacity = 0.2 + prog * 0.25;
      v.disc.rotation.z += dt * 0.6;
    } else if (e.kind === 'boulder') {
      v.lane.material.opacity = 0.2 + 0.25 * Math.abs(Math.sin(t / 110));
    } else if (e.kind === 'spikes') {
      v.cracks.material.opacity = 0.3 + 0.3 * Math.abs(Math.sin(t / 130));
    } else if (e.kind === 'crate') {
      v.shadow.scale.setScalar(0.8 + prog * 0.8);
    }
    return;
  }
  if (!v.fired) { v.fired = true; commitHazard(v); return; }
  const since = t - e.fireMs;
  if (e.kind === 'quicksand') {
    v.disc.rotation.z += dt * 1.6;
  } else if (e.kind === 'boulder') {
    const span = HAZARDS.boulder.life, f = clamp(since / span, 0, 1);
    const dx = Math.sin(e.angle), dz = Math.cos(e.angle), s = (f - 0.5) * ARENA_R * 2.4;
    v.rock.position.set(dx * s, 1.1, dz * s);
    v.rock.rotation.x += dt * 4;
    const wx = e.x + dx * s, wz = e.z + dz * s;
    if (ARENA && !v.late && !v.hitOnce && Math.hypot(P.x - wx, P.z - wz) < 1.5 && P.y < 1.4) {
      v.hitOnce = true;
      hazardHurt(14, 'rolling boulder');
      const d = Math.hypot(P.x - wx, P.z - wz) || 1;
      pkb = { x: (P.x - wx) / d * 11, z: (P.z - wz) / d * 11, t: 0.2 };
    }
  } else if (e.kind === 'spikes') {
    const rise = clamp(since / 300, 0, 1);
    v.spikes.forEach((m) => { m.scale.y = 1.7 * rise; m.position.y = 0.85 * rise; });
  } else if (e.kind === 'crate') {
    if (v.pickup && v.pickup.visible) {
      v.pickup.position.y = 0.6 + Math.sin(t / 240) * 0.12;
      v.pickup.rotation.y += dt * 2;
      if (ARENA && !v.claimedBy && Math.hypot(P.x - e.x, P.z - e.z) < 0.7 && P.y < 1.2 && !fainted) claimPickup(v, mp.id);
    } else if (!v.pickup) {
      v.crate.rotation.y += dt * 0.6;
    }
  }
}

// a weapon swing that lands on the crate; three hits open it
function smashCrate(hx, hz) {
  for (const v of HAZ.views.values()) {
    if (v.e.kind !== 'crate' || !v.fired || v.pickup || v.hp <= 0) continue;
    if (Math.hypot(v.e.x - hx, v.e.z - hz) > 1.3) continue;
    v.hp -= 1;
    burst(v.e.x, 0.8, v.e.z, '#b07a3a', 6);
    if (v.hp <= 0) {
      openCrate(v);
      if (mp.live) mp.channel.send({ type: 'broadcast', event: 'smash', payload: { id: mp.id, n: v.e.n } });
    }
  }
}

// the crate breaks and the prize drops out; it grants nothing until somebody touches it
function openCrate(v) {
  v.crate.visible = false;
  burst(v.e.x, 0.8, v.e.z, '#e0b450', 16);
  const cfg = BUFFS[buffAt(v.e.n)];
  const m = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: cfg.color }));
  m.scale.setScalar(0.3);
  m.position.set(0, 0.6, 0);
  v.g.add(m);
  v.parts.push(m);
  v.pickup = m;
  v.claimedBy = null;
  floatText(v.e.x, 1.8, v.e.z, cfg.name, cfg.color);
}

// first touch wins; two clients that both claim settle on the lower id, so they agree
function claimPickup(v, id) {
  if (v.claimedBy && v.claimedBy <= id) return;
  const won = v.claimedBy === mp.id && id !== mp.id;
  v.claimedBy = id;
  if (won && buff && buff.from === v.e.n) buff = null; // somebody beat me to it after all
  if (id !== mp.id) return;
  const cfg = BUFFS[buffAt(v.e.n)];
  buff = { id: buffAt(v.e.n), stat: cfg.stat, mul: cfg.mul, until: performance.now() + cfg.ms, from: v.e.n };
  v.pickup.visible = false;
  burst(v.e.x, 1.0, v.e.z, cfg.color, 14);
  floatText(P.x, 2.0, P.z, `${cfg.name}!`, cfg.color);
  hero.emote && hero.emote('happy', 1);
  if (mp.live) mp.channel.send({ type: 'broadcast', event: 'claim', payload: { id: mp.id, n: v.e.n } });
}

function disposeHazard(v) {
  scene.remove(v.g);
  v.g.traverse((o) => { if (o.material) o.material.dispose(); });
  if (v.light) { v.light.userData.busy = false; v.light.intensity = 0; v.light = null; }
  for (const c of v.circles) { const i = circles.indexOf(c); if (i >= 0) circles.splice(i, 1); }
}

/* The gladiator's staff. Player fireballs live in `fireballs` and only hurt monsters and
   other players, so a foe's shot needs its own list; it damages nobody but the person
   whose screen it is on, through the same self-applied path hazards use. */
const foeBalls = [];
function castFoeBall(mo) {
  const dx = P.x - mo.x, dz = P.z - mo.z, d = Math.hypot(dx, dz) || 1;
  const g = new THREE.Group();
  const core = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: '#fff4c0' }));
  core.scale.setScalar(0.12);
  const shell = new THREE.Mesh(FB_GEO, new THREE.MeshBasicMaterial({ color: '#ff5a2a' }));
  shell.scale.setScalar(0.22);
  g.add(core, shell);
  g.position.set(mo.x, 1.15, mo.z);
  scene.add(g);
  foeBalls.push({ g, x: mo.x, y: 1.15, z: mo.z, dx: dx / d, dz: dz / d, dist: 0, trailT: 0, from: mo });
  burst(mo.x, 1.15, mo.z, '#ff8a2a', 4);
}
function updateFoeBalls(dt) {
  for (let i = foeBalls.length - 1; i >= 0; i--) {
    const b = foeBalls[i], step = 11 * dt;
    b.x += b.dx * step; b.z += b.dz * step; b.dist += step;
    b.g.position.set(b.x, b.y, b.z);
    b.trailT += dt;
    if (b.trailT > 0.03) { b.trailT = 0; burst(b.x, b.y, b.z, '#ff5a2a', 1); }
    const cx = Math.floor(b.x), cz = Math.floor(b.z);
    const wall = cx < 0 || cz < 0 || cx >= MAP_W || cz >= MAP_H || blocked[cz][cx]
      || circles.some(([x, z, r]) => Math.hypot(b.x - x, b.z - z) < r) || inSafe(b.x, b.z); // spells fizzle on the camp's ring
    const onMe = !fainted && Math.hypot(P.x - b.x, P.z - b.z) < 0.75 && P.y < 1.8;
    if (onMe && parrying()) { // the mirror shield sends it straight back at whoever threw it
      floatText(P.x, 2, P.z, 'Reflected!', '#cfefff');
      burst(b.x, b.y, b.z, '#cfefff', 12);
      shootAt(b.from.x, b.from.z);
      scene.remove(b.g);
      b.g.traverse((o) => o.material && o.material.dispose());
      foeBalls.splice(i, 1);
      continue;
    }
    if (onMe || wall || b.dist > 16) {
      burst(b.x, b.y, b.z, '#ff8a2a', 10);
      if (onMe) hazardHurt(11, "a gladiator's fire");
      scene.remove(b.g);
      b.g.traverse((o) => o.material && o.material.dispose());
      foeBalls.splice(i, 1);
    }
  }
}

function updateHazards(dt) {
  if (!PIT) return; // PIT draws them, ARENA is what they can touch — see commitHazard
  const t = hazardNow(), live = eventsNear(t), want = new Set(live.map((e) => e.n));
  for (const [n, v] of HAZ.views) if (!want.has(n)) { disposeHazard(v); HAZ.views.delete(n); }
  for (const e of live) {
    let v = HAZ.views.get(e.n);
    if (!v) { v = makeHazard(e); v.late = t >= e.fireMs; HAZ.views.set(e.n, v); }
    tickHazard(v, t, dt);
  }
}

/* ---------- arena PvP ----------
   The attacker's game decides a hit (sword reach or fireball contact against where it sees the other
   player) and sends 'hit'. The target applies its own defence, owns its HP and tells everyone
   ('ouch'), so every health bar agrees. At 0 HP it sends 'ko' (the kill feed), shows the knockout
   screen and respawns at the city plaza. Hits are trusted for now: a server check can come later. */
const arena = { kills: 0, deaths: 0 }; // this visit (the browser tab), kept across respawns
try { Object.assign(arena, JSON.parse(sessionStorage.getItem('realm_arena')) || {}); } catch (e) {}
const saveArena = () => { try { sessionStorage.setItem('realm_arena', JSON.stringify(arena)); } catch (e) {} };
const weaponName = (hand) => { const id = ((charData || DEFAULT_CHAR).equipment || {})[hand === 'L' ? 'lhand' : 'rhand']; return id ? nameOf(id) : 'fists'; };
function goTo(href, state) {
  if (leaving) return;
  leaving = true;
  $('fade').style.opacity = 1;
  const to = REALM.leaveFor(href, state); // one word, what it carries handed over (realm.js)
  setTimeout(() => { location.href = to; }, 350);
}
function hitPlayer(g, power, hand, magic, slow) {
  if (!mp.live || g.dead || g.hid || fainted) return;
  if (ARENA ? g.y > 2 : !(A.land && rimPvp(P.x, P.z) && rimPvp(g.x, g.z))) return; // up in the stands, or off the rim: not in the fight
  mp.channel.send({ type: 'broadcast', event: 'hit', payload: {
    to: g.id, by: mp.id, name: mp.name, dmg: Math.max(1, Math.round(power + Math.random() * 4)),
    x: +P.x.toFixed(2), z: +P.z.toFixed(2), weapon: weaponName(hand), magic: !!magic, slow: slow || null } });
}
function onHit(d) {
  if (!(ARENA || (A.land && rimPvp(P.x, P.z))) || d.to !== mp.id || fainted || performance.now() < safeUntil) return;
  if (d.magic && parrying()) { // a raised mirror shield: no damage, and it goes back the way it came
    floatText(P.x, 2, P.z, 'Reflected!', '#cfefff');
    burst(P.x, 1.2, P.z, '#cfefff', 12);
    shootAt(d.x, d.z);
    return;
  }
  if (dodging()) return; // a roll goes through a sword and a spell alike
  const now = performance.now();
  if (!d.magic && CM.parryGrade(guard.at, now, { parryMs: parryMs(), guardUntil: guard.until }) === 'perfect') { floatText(P.x, 2.1, P.z, 'Parry!', '#cfefff', 'heavy'); sfx('parry'); return; }
  if (wardBlocks()) return; // Phoenix Ward works in the arena too
  if (d.slow) chill(d.slow);
  let dmg = A.land ? CM.damage(d.dmg, statNow('def')) : Math.max(1, Math.round(d.dmg * 50 / (50 + statNow('def'))));
  if (now < guard.until && stamina >= blockCost()) { dmg = Math.max(1, Math.ceil(dmg * 0.3)); stamina -= blockCost(); staminaAt = now; sfx('block'); } else sfx('hurt', dmg / stats.hp * 3);
  hp = Math.max(0, hp - dmg);
  const dx = P.x - d.x, dz = P.z - d.z, dist = Math.hypot(dx, dz) || 1;
  pkb = { x: dx / dist * 7, z: dz / dist * 7, t: 0.14 };
  shake = Math.max(shake, 0.12 + Math.min(0.25, dmg / stats.hp));
  hurtFlash(dmg / stats.hp);
  hero.hurt();
  floatText(P.x, 1.5, P.z, `-${dmg}`, '#ff6b6b');
  updateHud();
  mp.channel.send({ type: 'broadcast', event: 'ouch', payload: { id: mp.id, dmg, hp, mhp: stats.hp } });
  if (hp <= 0) knockedOut(d);
}
function onOuch(d) {
  const g = ghosts.get(d.id);
  if (!g) return;
  g.hp = d.hp; g.mhp = d.mhp;
  floatText(g.x, 1.15, g.z, `-${d.dmg}`, "#ffffff");
}
function onKo(d) {
  const g = ghosts.get(d.id);
  if (g) { g.dead = true; g.hp = 0; burst(g.x, 0.8, g.z, '#ff5a5a', 16); }
  if (d.by === mp.id) { arena.kills++; saveArena(); floatText(P.x, 2.2, P.z, `You took down ${d.name}!`, '#c8ff2e'); hero.emote('happy', 1); }
  killFeed(d.byName, d.magic, d.name, d.by === mp.id);
}
function killFeed(by, magic, victim, mine, meDied) {
  const el = document.createElement('div');
  el.className = 'kill' + (mine || meDied ? ' mine' : '');
  const span = (cls, text) => { const sp = document.createElement('span'); if (cls) sp.className = cls; sp.textContent = String(text); return sp; };
  el.append(span(mine ? 'me' : 'them', by), span('', magic ? '\u{1F525}' : '\u2694\uFE0F'), span(meDied ? 'me' : 'them', victim));
  const feed = $('killFeed');
  feed.prepend(el);
  while (feed.children.length > 4) feed.lastChild.remove();
  setTimeout(() => { el.style.opacity = 0; }, 6000);
  setTimeout(() => el.remove(), 6600);
}
function knockedOut(d) {
  if (LANDDEATH) { // downed on the rim: the hero who did it may take your pack at once (the server checks the hit log)
    if (mp.live) mp.channel.send({ type: 'broadcast', event: 'ko', payload: { id: mp.id, name: mp.name, by: d.by, byName: d.name, weapon: d.weapon, magic: d.magic } });
    killFeed(d.name, d.magic, mp.name, false, true);
    LANDDEATH.fall({ by: d.by });
    return;
  }
  exitLock();
  fainted = true;
  arena.deaths++;
  saveArena();
  if (mp.live) mp.channel.send({ type: 'broadcast', event: 'ko', payload: { id: mp.id, name: mp.name, by: d.by, byName: d.name, weapon: d.weapon, magic: d.magic } });
  killFeed(d.name, d.magic, mp.name, false, true);
  burst(P.x, 0.8, P.z, '#ff5a5a', 16);
  $('deathBy').textContent = `${d.name}'s ${d.weapon}`;
  $('deathStats').textContent = `This visit: ${arena.kills} kill${arena.kills === 1 ? '' : 's'} · ${arena.deaths} death${arena.deaths === 1 ? '' : 's'}`;
  $('death').hidden = false;
  const CITY = '/realm/world3d/?area=city&from=respawn';
  let left = 3;
  const tick = () => {
    $('deathCount').textContent = `Respawning at Kingdom City plaza in ${left}...`;
    if (left-- <= 0) goTo(CITY); else setTimeout(tick, 1000);
  };
  tick();
  $('againBtn').onclick = () => goTo('/realm/world3d/?area=arena&from=city');
  $('cityBtn').onclick = () => goTo(CITY);
}
if (PIT) { // one tap out, so leaving is never a hunt for the gate
  const way = A.exits[0];
  $('leaveBtn').hidden = false;
  $('leaveBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); goTo(way.href); });
}
if (ARENA) {
  $('arenaBar').hidden = false;
  chatLine('', 'Welcome to the arena: player hits do damage in here. Follow the arrows out the south gate, or tap Leave.', true);
}
if (STANDS) {
  $('arenaBar').hidden = false;
  $('arenaK').textContent = '';
  $('arenaD').textContent = '';
  chatLine('', 'You are in the crowd: nothing down there can touch you, and you cannot touch it. Follow the arrows out the north gate, or tap Leave, and come back round to the arena door if you would rather fight.', true);
}

/* ---------- farming: player plots, crops and plot buildings ----------
   Six fenced plots in the Avenues, leased on-chain (realmClaimPlot through the relay: 7 days, renew
   in the last 2, one per Send ID). Walk up to a FOR LEASE sign and press F. On your own plot,
   1 / 2 / 3 pick a seed, F on empty soil plants it and F on a ripe crop harvests it. Crops grow on
   the real clock, also while you're away. G opens build mode: Growth Altar, Clubhouse, Scarecrow
   (R rotates, F places, X picks one back up for a refund). Your farm is kept in your save (`farm`);
   who holds which plot, and everyone's farm, come from GET /plots, and live from `farm` frames on
   the realm socket. ?farmfast=1 turns minutes into seconds. */
const FAST = new URLSearchParams(location.search).has('farmfast') ? 60 : 1;
const MIN = 60000 / FAST;
const SEEDS = Object.keys(CROPS);
const PLOTS = (A.plots || []).filter((p) => p[4] === 'player').map(([x1, y1, x2, y2, , id, side]) => {
  const g0 = gateAt(x1, x2);
  return { id, x1, y1, x2, y2, side, i0: x1 + 1, j0: y1 + 1, nx: x2 - x1 - 1, nz: y2 - y1 - 1, sign: { x: g0 + 4.3, z: side === 's' ? y2 + 1.55 : y1 - 0.55 } };
});
const LEASE_MS = 7 * 86400000, RENEW_MS = 2 * 86400000;
const msOf = (t) => (t > 1e12 ? t : t * 1000); // the chain counts seconds
const holders = new Map(); // plot id -> { account, name, until (ms) }, from GET /plots
const myLease = () => (SIGNED && ME.plot && msOf(ME.plot.until) > Date.now() ? ME.plot : null);
if (myLease()) {
  const id = myLease().id, local = REALM.load('farm');
  const fresh = local && local.id === id && local.at && Date.now() - local.at < 600000;
  const saved = fresh ? local : ME.save && ME.save.farm && ME.save.farm.id === id ? ME.save.farm : null;
  myFarm = Object.assign({ crops: {}, builds: [], boost: [0, 0], members: [], claimed: Date.now() }, saved, { id, owner: mp.name });
  delete myFarm.at;
}
const farms = new Map(); // plot id -> farm: { id, owner, claimed, crops: { 'i,j': { k, t } }, builds: [{ k, i, j, r }], boost: [from, to], members }
if (myFarm) farms.set(myFarm.id, myFarm);
let selSeed = SEEDS[0], building = null;

const saveFarm = () => { REALM.store('farm', myFarm ? { ...myFarm, at: Date.now() } : null); saveField(); };
function sendFarm() { if (mp.live && myFarm) mp.channel.send({ type: 'broadcast', event: 'farm', payload: { farm: myFarm } }); }
function farmChanged() { saveFarm(); sendFarm(); }
// a farm frame is drawn only for the plot its sender holds on-chain; an unknown one asks /plots again
const pendingFarms = new Map();
function onFarm(payload) {
  const f = payload && payload.farm;
  if (!f || typeof f !== 'object' || !(f.id >= 1 && f.id <= 6) || (myFarm && f.id === myFarm.id)) return;
  const h = holders.get(f.id);
  if (!h || h.name !== payload.name) { pendingFarms.set(f.id, payload); refreshPlotsSoon(); return; }
  if (!farms.has(f.id) && PLOTS.length) chatLine('', `${h.name} farms Plot ${f.id}`, true);
  farms.set(f.id, { crops: {}, builds: [], boost: [0, 0], members: [], ...f, owner: h.name });
}
async function loadPlots() {
  if ((!PLOTS.length && !CLUB) || !ME.online) return;
  let list;
  try { list = await REALM.plots(); } catch (e) { return; }
  if (!Array.isArray(list)) return;
  holders.clear();
  for (const row of list) {
    const until = msOf(+row.until || 0);
    if (!(+row.account > 0) || until < Date.now()) continue;
    holders.set(+row.id, { account: +row.account, name: row.name || `Send ID #${row.account}`, until });
    if (myFarm && +row.id === myFarm.id && SIGNED && +row.account === +ME.account) { ME.plot = { id: myFarm.id, until: row.until }; continue; } // mine: my copy is the newest
    const f = row.farm && typeof row.farm === 'object' ? row.farm : {};
    farms.set(+row.id, { crops: {}, builds: [], boost: [0, 0], members: [], ...f, id: +row.id, owner: holders.get(+row.id).name });
  }
  for (const id of [...farms.keys()]) {
    if (holders.has(id)) continue;
    const f = farms.get(id);
    if (f === myFarm && Date.now() - (myFarm.claimed || 0) < 180000) continue; // just leased: the chain is catching up
    farms.delete(id);
    if (f === myFarm) { myFarm = null; ME.plot = null; saveFarm(); chatLine('', `Your lease on Plot ${id} has ended.`, true); }
  }
  for (const [id, payload] of pendingFarms) { pendingFarms.delete(id); const h = holders.get(id); if (h && h.name === payload.name) onFarm(payload); }
  if (CLUB) showClubOwner();
}
let plotsTimer = 0, plotsAt = 0;
function refreshPlotsSoon() {
  if (plotsTimer) return;
  plotsTimer = setTimeout(() => { plotsTimer = 0; plotsAt = Date.now(); loadPlots(); }, Math.max(0, 10000 - (Date.now() - plotsAt)));
}
if (PLOTS.length || CLUB) { loadPlots(); setInterval(loadPlots, 60000); }
const plotOf = (id) => PLOTS.find((p) => p.id === id);
// blocks: each farm keeps them packed in farm.blocks; unpacked copies are cached per plot
const voxCache = new Map(); // plot id -> { src, vox }
function voxOf(p) {
  const f = farms.get(p.id), src = (f && f.blocks) || '';
  let c = voxCache.get(p.id);
  if (!c || c.src !== src) { c = { src, vox: unpack(src, p.nx, p.nz) }; voxCache.set(p.id, c); }
  return c.vox;
}
// the plot whose soil (plus a hitbox margin) covers (x, z)
const blockPlotAt = (x, z) => PLOTS.find((p) => x > p.i0 - 0.5 && x < p.i0 + p.nx + 0.5 && z > p.j0 - 0.5 && z < p.j0 + p.nz + 0.5);
function groundAt(x, z, feetY) {
  // Per TILE, not per point. `blocked` is built from each tile's centre, so a floor read
  // from the exact position disagrees with it at the tile edges — and standing on the rim
  // of a walkable tier tile would read the ground off its edge and drop you through.
  if (STANDS) return standY(Math.floor(x) + 0.5, Math.floor(z) + 0.5);
  const p = blockPlotAt(x, z);
  return p && farms.get(p.id) ? standHeight(voxOf(p), x - p.i0, z - p.j0, feetY) : 0;
}
function solidAt(x, z, feetY) {
  const p = blockPlotAt(x, z);
  return !!(p && farms.get(p.id) && blockedAt(voxOf(p), x - p.i0, z - p.j0, feetY));
}
function blockCellAt(x, y, z) {
  const p = blockPlotAt(x, z);
  if (!p || !farms.get(p.id) || y < 0) return false;
  const c = voxOf(p).get(Math.floor(x - p.i0), Math.floor(z - p.j0), Math.floor(y));
  return !!(c && BLOCKS[c.t].solid);
}
function setBlocks(id, packed) {
  const f = farms.get(id);
  if (!f) return;
  f.blocks = packed;
  if (f === myFarm) farmChanged();
}
const soilAt = (x, z) => PLOTS.find((p) => x >= p.i0 && x < p.i0 + p.nx && z >= p.j0 && z < p.j0 + p.nz);
const onPlot = (p) => p && P.x >= p.x1 && P.x < p.x2 + 1 && P.z >= p.y1 && P.z < p.y2 + 1;
function farmTile() { const p = soilAt(P.x, P.z); return p && { p, i: Math.floor(P.x) - p.i0, j: Math.floor(P.z) - p.j0 }; }
const buildAt = (f, i, j) => (f.builds || []).find((b) => { const s = BUILDS[b.k].size; return i >= b.i && i < b.i + s && j >= b.j && j < b.j + s; });
const boosted = (f, now = Date.now()) => f.boost && now < f.boost[1];
function cropProgress(f, c, now = Date.now()) {
  const [b0, b1] = f.boost || [0, 0], extra = Math.max(0, Math.min(now, b1) - Math.max(c.t, b0)) * (ALTAR.speed - 1);
  return Math.min(1, (now - c.t + extra) / (CROPS[c.k].grow * MIN));
}
const stageOf = (pr) => (pr >= 1 ? 3 : pr >= 0.5 ? 2 : pr >= 0.12 ? 1 : 0);
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function timeLeft(f, c) {
  const pr = cropProgress(f, c);
  return (1 - pr) * CROPS[c.k].grow * MIN / (boosted(f) ? ALTAR.speed : 1);
}

// ---- actions
// leases are on-chain moves, relayed by the game server (no wallet pop-up)
let plotBusy = false;
async function plotMove(fn, args, busyText) {
  if (plotBusy) return false;
  plotBusy = true;
  toast(busyText);
  try { await REALM.relay(fn, args); return true; } catch (e) { toast(e.message); chatLine('', e.message, true); return false; } finally { plotBusy = false; }
}
async function claimPlot(p) {
  if (myFarm || farms.has(p.id) || holders.has(p.id)) return;
  if (!(await plotMove('realmClaimPlot', [p.id], `Leasing Plot ${p.id}\u2026`))) return;
  ME.plot = { id: p.id, until: Math.floor((Date.now() + LEASE_MS) / 1000) };
  holders.set(p.id, { account: ME.account, name: mp.name, until: Date.now() + LEASE_MS });
  myFarm = { id: p.id, owner: mp.name, claimed: Date.now(), crops: {}, builds: [], boost: [0, 0], members: [] };
  farms.set(p.id, myFarm);
  farmChanged();
  floatText(P.x, 2.2, P.z, `Plot ${p.id} is yours for 7 days!`, '#c8ff2e');
  hero.emote('happy', 1.2);
  burst(p.sign.x, 1.4, p.sign.z, '#c8ff2e', 14);
  chatLine('', `You leased Plot ${p.id} for 7 days (renew in its last 2). Buy seeds at the Seed Shop, then press E on the soil to plant. G builds.`, true);
}
async function renewPlot() {
  const l = myLease();
  if (!l || !(await plotMove('realmRenewPlot', [], `Renewing Plot ${l.id}\u2026`))) return;
  ME.plot = { id: l.id, until: Math.floor((msOf(l.until) + LEASE_MS) / 1000) };
  floatText(P.x, 2.2, P.z, `Plot ${l.id} is yours for 7 more days`, '#c8ff2e');
}
async function leavePlot() {
  const f = myFarm;
  if (!f || !(await plotMove('realmLeavePlot', [], `Leaving Plot ${f.id}\u2026`))) return;
  farms.delete(f.id);
  holders.delete(f.id);
  myFarm = null;
  ME.plot = null;
  saveFarm();
  chatLine('', `You gave up Plot ${f.id}. Its sign says FOR LEASE again.`, true);
}
const dur = (ms) => { const h = Math.max(0, Math.round(ms / 3600000)); return h >= 48 ? `${Math.round(h / 24)} days` : `${h} h`; };
function plant(key) {
  const id = selSeed + '_seed';
  if (!(field.bag[id] > 0) || myFarm.crops[key]) return;
  field.bag[id] -= 1;
  myFarm.crops[key] = { k: selSeed, t: Date.now() };
  saveField(); renderBag(); farmChanged();
  burst(P.x, 0.3, P.z, '#8a5a36', 6);
}
function harvest(key) {
  const c = myFarm.crops[key];
  if (!c || cropProgress(myFarm, c) < 1) return;
  const n = CROPS[c.k].yield;
  field.bag[c.k] = (field.bag[c.k] || 0) + n;
  delete myFarm.crops[key];
  saveField(); renderBag(); updateHud(); farmChanged();
  floatText(P.x, 1.7, P.z, `+${n} ${CROPS[c.k].name}`, '#ffb04a');
  burst(P.x, 0.5, P.z, '#ffd23a', 8);
}
function offerAltar() {
  if (!(field.bag[ALTAR.offering] > 0) || boosted(myFarm)) return;
  field.bag[ALTAR.offering] -= 1;
  const now = Date.now();
  myFarm.boost = [now, now + ALTAR.minutes * MIN];
  saveField(); renderBag(); farmChanged();
  floatText(P.x, 2.2, P.z, `Crops grow ${ALTAR.speed}x faster!`, '#5affd8');
  hero.emote('happy', 1);
}
const NOOP = () => {};
const info = (text) => ({ text, btn: '', info: true, run: NOOP });
function farmAction() {
  if (!PLOTS.length) return null;
  if (building) return buildAction();
  for (const p of PLOTS) if (Math.hypot(P.x - p.sign.x, P.z - p.sign.z) < 2.2) {
    const f = farms.get(p.id), h = holders.get(p.id);
    if (f && f === myFarm) {
      const l = myLease(), left = l ? msOf(l.until) - Date.now() : 0;
      if (l && left < RENEW_MS) return { text: `Press E to renew your lease on Plot ${p.id} (ends in ${dur(left)})`, btn: '\u{1F501} Renew', run: renewPlot };
      return info(`Your farm · Plot ${p.id}${l ? ` · lease ends in ${dur(left)}` : ''} · G to build · /leaveplot gives it up`);
    }
    if (f || h) return info(`${(h && h.name) || f.owner}'s Farm · Plot ${p.id}`);
    if (myFarm) return info(`Plot ${p.id} is for lease (you farm Plot ${myFarm.id}: one plot per Send ID)`);
    if (!SIGNED) return info(`Plot ${p.id} is for lease · sign in at Sendy Universe to farm it`);
    if (!ME.module) return info(`Plot ${p.id} opens for lease once the Realm is on this world`);
    return { text: `Press E to lease Plot ${p.id} for 7 days (free)`, btn: '\u{1F331} Lease', run: () => claimPlot(p) };
  }
  // buildings: anyone's clubhouse (members only), your own altar
  for (const f of farms.values()) for (const b of f.builds || []) {
    const p = plotOf(f.id), s = BUILDS[b.k].size, cx = p.i0 + b.i + s / 2, cz = p.j0 + b.j + s / 2, d = Math.hypot(P.x - cx, P.z - cz);
    if (b.k === 'clubhouse' && d < 2.6) {
      const ok = f === myFarm || (f.members || []).includes(mp.name);
      return ok ? { text: `Press E to go into ${f === myFarm ? 'your' : f.owner + "'s"} clubhouse`, btn: '\u{1F3E0} Go in', run: () => goTo(`/realm/world3d/?area=clubhouse&plot=${f.id}`) }
        : info(`${f.owner}'s Clubhouse · members only`);
    }
    if (b.k === 'altar' && f === myFarm && d < 2) {
      if (boosted(f)) return info(`Growth Altar · crops grow ${ALTAR.speed}x faster for ${mmss(f.boost[1] - Date.now())}`);
      if (field.bag[ALTAR.offering] > 0) return { text: `Press E to offer a ${nameOf(ALTAR.offering)}: crops grow ${ALTAR.speed}x faster for ${ALTAR.minutes} min`, btn: '\u{1F48E} Offer', run: offerAltar };
      return info(`Growth Altar · offer a ${nameOf(ALTAR.offering)} to make your crops grow ${ALTAR.speed}x faster`);
    }
  }
  const t = farmTile();
  if (!t || !myFarm || t.p.id !== myFarm.id || buildAt(myFarm, t.i, t.j) || P.y > 0.3 || voxOf(t.p).get(t.i, t.j, 0)) return null;
  const key = `${t.i},${t.j}`, c = myFarm.crops[key];
  if (c) {
    if (cropProgress(myFarm, c) >= 1) return { text: `Press E to harvest ${CROPS[c.k].name}`, btn: '\u{1F9FA} Harvest', run: () => harvest(key) };
    return info(`${CROPS[c.k].name} · growing · ${mmss(timeLeft(myFarm, c))} left`);
  }
  const have = field.bag[selSeed + '_seed'] || 0;
  if (!have) return info(`No ${CROPS[selSeed].name} seeds · buy some at the Seed Shop (1 / 2 / 3 switch seeds)`);
  return { text: `Press E to plant ${CROPS[selSeed].name} (${have} seeds)`, btn: '\u{1F331} Plant', run: () => plant(key) };
}

// ---- build mode
const BUILD_KEYS = Object.keys(BUILDS);
function buildTarget() {
  const p = plotOf(myFarm.id), s = BUILDS[building.k].size;
  const tx = Math.floor(P.x + Math.sin(P.heading) * (1 + s / 2)) - p.i0, tz = Math.floor(P.z + Math.cos(P.heading) * (1 + s / 2)) - p.j0;
  const i = clamp(tx - Math.floor((s - 1) / 2), 0, p.nx - s), j = clamp(tz - Math.floor((s - 1) / 2), 0, p.nz - s); // snaps inside the soil
  let why = '';
  if (i < 0 || j < 0 || i + s > p.nx || j + s > p.nz) why = 'outside your soil';
  else for (let y = j; y < j + s && !why; y++) for (let x = i; x < i + s; x++) {
    if (voxOf(p).get(x, y, 0)) { why = 'blocks in the way'; break; }
    if (myFarm.crops[`${x},${y}`]) { why = 'crops in the way'; break; }
    if (buildAt(myFarm, x, y)) { why = 'something is already there'; break; }
    if (Math.floor(P.x) === p.i0 + x && Math.floor(P.z) === p.j0 + y) { why = 'you are standing there'; break; }
  }
  const count = myFarm.builds.filter((b) => b.k === building.k).length;
  if (!why && count >= BUILDS[building.k].max) why = `you have the max (${BUILDS[building.k].max})`;
  if (!why && field.coins < BUILDS[building.k].cost) why = `needs ${BUILDS[building.k].cost} coins`;
  const hit = buildAt(myFarm, tx, tz);
  return { p, i, j, s, why, hit };
}
const BAR = [...BUILD_KEYS, ...BLOCK_IDS.map((id) => 'block:' + id)];
const blockMode = () => !!building && building.k.startsWith('block:');
const blockType = () => building.k.slice(6);
// ---- blocks: aim with the mouse (or a tap), place with F / a click, break with X / a right-click
const mouse = { x: 0, y: 0, has: false }; // last pointer position over the game, in NDC
let tapMode = 'place'; // phones: what a confirmed tap does
const TOUCH = navigator.maxTouchPoints > 0;
const nextItem = () => { building.k = BAR[(BAR.indexOf(building.k) + 1) % BAR.length]; if (building.ghost) { scene.remove(building.ghost); building.ghost = null; } renderBuildBar(); };
const tapBtn = (id, fn) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
tapBtn('buildBtn', () => { if (building) setBuilding(false); else if (myFarm && onPlot(plotOf(myFarm.id))) setBuilding(true); });
tapBtn('nextBtn', () => building && nextItem());
tapBtn('rotBtn', () => { if (building) building.r = (building.r + 1) % 4; });
tapBtn('breakBtn', () => { tapMode = tapMode === 'break' ? 'place' : 'break'; });
const AIM = new THREE.Raycaster(), AIM_NDC = new THREE.Vector2();
const CAM_RAY = new THREE.Raycaster(), CAM_DIR = new THREE.Vector3();
const SH_F = new THREE.Vector3(), SH_R = new THREE.Vector3(), SH_P = new THREE.Vector3(), SH_W = new THREE.Vector3(); // shoulder camera
function blockCtx(p) {
  return {
    crops: new Set(Object.keys(myFarm.crops || {})),
    builds: (myFarm.builds || []).map((b) => ({ i: b.i, j: b.j, size: BUILDS[b.k].size })),
    players: [P, ...ghosts.values()].map((q) => ({ x: q.x - p.i0, z: q.z - p.j0, y: q.y })),
  };
}
function aimBlock() {
  if (!myFarm || !building) return null;
  const p = plotOf(myFarm.id), vox = voxOf(p);
  AIM.setFromCamera(AIM_NDC.set(mouse.has && !mouseLook() ? mouse.x : 0, mouse.has && !mouseLook() ? mouse.y : 0), camera); // first person: the crosshair
  const seeThrough = (i, j, k) => { const c = vox.get(i, j, k); return hiddenBlocks.has(`${p.id}:${i},${j},${c && c.upper ? k - 1 : k}`); };
  const o = AIM.ray.origin, d = AIM.ray.direction, h = raycast(vox, o.x - p.i0, o.y, o.z - p.j0, d.x, d.y, d.z, 60, seeThrough);
  if (!h) return null;
  const place = [h.i + h.nx, h.j + h.nz, h.k + h.ny], t = blockMode() ? blockType() : null;
  const why = !t ? '' : !(field.bag['block_' + t] > 0) ? `no ${BLOCKS[t].name} in your bag` : canPlace(vox, place[0], place[1], place[2], t, blockCtx(p));
  return { i: h.i, j: h.j, k: h.k, place, breakable: !h.soil, why };
}
function setPlotBlocks(p, vox) {
  const packed = pack(vox);
  voxCache.set(p.id, { src: packed, vox });
  myFarm.blocks = packed;
  const v = plotViews.get(p.id);
  v.blocksSrc = packed;
  rebuildBlocks(p); // drawn this frame, not on the next farm tick
  saveField(); renderBag(); farmChanged();
  if (building) renderBuildBar();
}
function placeBlock() {
  const a = aimBlock();
  if (!a || a.why || !blockMode()) return;
  const p = plotOf(myFarm.id), t = blockType(), vox = voxOf(p);
  field.bag['block_' + t] -= 1;
  vox.set(a.place[0], a.place[1], a.place[2], t, building.r);
  setPlotBlocks(p, vox);
}
function breakBlock() {
  const a = aimBlock();
  if (!a || !a.breakable) return;
  const p = plotOf(myFarm.id), vox = voxOf(p), c = vox.get(a.i, a.j, a.k);
  if (!c) return;
  vox.del(a.i, a.j, a.k);
  field.bag['block_' + c.t] = (field.bag['block_' + c.t] || 0) + 1;
  setPlotBlocks(p, vox);
  burst(p.i0 + a.i + 0.5, a.k + 0.5, p.j0 + a.j + 0.5, '#d8c8a8', 8);
}
function blockAction() {
  const a = aimBlock(), t = blockType(), it = BLOCKS[t];
  if (!a) return info(TOUCH ? `${it.name} · tap your soil` : `${it.name} · point at your soil · R rotate · Esc done`);
  if (tapMode === 'break' && TOUCH) return info(a.breakable ? 'Break · tap the block again to break it' : 'Break · tap a block');
  if (a.why) return info(`${it.name} · ${a.why}${a.breakable && !TOUCH ? ' · X or right-click breaks the block you point at' : ''}`);
  return { text: TOUCH ? `${it.name} (${field.bag['block_' + t]}) · tap again or Place` : `Press E or click to place ${it.name} (${field.bag['block_' + t]} left) · X or right-click breaks · R rotate`, btn: '\u{1F9F1} Place', run: placeBlock };
}
addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1; mouse.has = true; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
{ // a short click places (left) or breaks (right); a drag still turns the camera
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), b: e.button }; });
  let lastTap = null;
  canvas.addEventListener('pointerup', (e) => {
    if (!down || !blockMode() || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || performance.now() - down.t > 300) { down = null; return; }
    down = null;
    if (e.pointerType === 'touch') { // phones: the first tap aims (the ghost shows), a second tap on the same spot confirms
      mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1; mouse.has = true;
      const a = aimBlock(), cell = a && (tapMode === 'break' ? `${a.i},${a.j},${a.k}` : a.place.join());
      if (cell && lastTap && lastTap.cell === cell && performance.now() - lastTap.t < 1500) { if (tapMode === 'break') breakBlock(); else placeBlock(); lastTap = null; }
      else lastTap = cell ? { cell, t: performance.now() } : null;
      return;
    }
    if (e.button === 2) breakBlock(); else if (e.button === 0) placeBlock();
  });
}
function buildAction() {
  if (blockMode()) return blockAction();
  const t = buildTarget(), it = BUILDS[building.k];
  if (t.why) return info(`${it.name} · ${t.why}${t.hit ? ` · X picks up the ${BUILDS[t.hit.k].name}` : ''}`);
  return { text: `Press E to build a ${it.name} (${it.cost} coins) · R rotate · Esc done`, btn: '\u{1F528} Build', run: placeBuild };
}
function placeBuild() {
  const t = buildTarget(), it = BUILDS[building.k];
  if (t.why) return;
  field.coins -= it.cost;
  myFarm.builds.push({ k: building.k, i: t.i, j: t.j, r: building.r });
  saveField(); updateHud(); farmChanged();
  burst(t.p.i0 + t.i + t.s / 2, 1, t.p.j0 + t.j + t.s / 2, '#c8ff2e', 16);
  floatText(P.x, 2.2, P.z, `Built a ${it.name}!`, '#c8ff2e');
}
function pickUpBuild() {
  const { hit } = buildTarget();
  if (!hit) return;
  myFarm.builds.splice(myFarm.builds.indexOf(hit), 1);
  field.coins += BUILDS[hit.k].cost;
  saveField(); updateHud(); farmChanged();
  floatText(P.x, 2.2, P.z, `Picked up the ${BUILDS[hit.k].name} (+${BUILDS[hit.k].cost} gold)`, '#ffd34a');
}
function setBuilding(on) {
  if (building && building.ghost) { scene.remove(building.ghost); building.ghost = null; }
  building = on ? { k: (building && building.k) || BAR[0], r: (building && building.r) || (plotOf(myFarm.id).side === 's' ? 0 : 2), ghost: null } : null;
  $('buildBar').hidden = $('buildMode').hidden = !building;
  document.body.classList.toggle('building', !!building);
  if (building && !mouseLook()) exitLock();
  if (building) renderBuildBar();
}
// build mode and your own plot keep their keys (numbers pick a seed or a piece); true when a key was theirs
function farmKey(code) {
  if (building) {
    if (code === 'Escape' || code === 'KeyG' || !onPlot(plotOf(myFarm.id))) { setBuilding(false); return true; }
    if (code === 'KeyR') building.r = (building.r + 1) % 4;
    if (code === 'KeyX') { if (blockMode()) breakBlock(); else pickUpBuild(); }
    const n = +code.replace('Digit', '');
    if (n >= 1 && n <= BAR.length) { building.k = BAR[n - 1]; if (building.ghost) { scene.remove(building.ghost); building.ghost = null; } renderBuildBar(); }
    return /^Digit/.test(code);
  }
  if (!myFarm || !onPlot(plotOf(myFarm.id))) return false;
  const n = +code.replace('Digit', '');
  if (n >= 1 && n <= SEEDS.length) { selSeed = SEEDS[n - 1]; renderSeedBar(); return true; }
  if (code === 'KeyG') setBuilding(true);
  return false;
}

// ---- models: crops (origin = tile centre), buildings (origin = footprint centre, front = +z), signs
function cropBuild(k, st) {
  put('toon', 'sph', st < 2 ? '#6a4428' : '#7a5232', 0, 0, 0, 0.34, 0.1, 0.34); // mound
  if (st === 0) { for (let a = 0; a < 3; a++) put('toon', 'sph', '#f0dca0', Math.cos(a * 2.1) * 0.08, 0.08, Math.sin(a * 2.1) * 0.08, 0.035); return; }
  if (st === 1) {
    put('toon', 'cyl', '#5aa83a', 0, 0.14, 0, 0.02, 0.18, 0.02);
    for (const s of [-1, 1]) put('toon', 'sph', k === 'wheat' ? '#9ad84a' : '#7ad44a', s * 0.09, 0.24, 0, 0.1, 0.03, 0.05, 0, 0, s * 0.5);
    return;
  }
  const ripe = st === 3;
  if (k === 'carrot') {
    const n = ripe ? 8 : 5, L = ripe ? 0.46 : 0.3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, t = 0.35 + hash(i, st, 601) * 0.3, tx = Math.cos(a) * Math.sin(t) * L, tz = Math.sin(a) * Math.sin(t) * L, ty = 0.08 + Math.cos(t) * L;
      put('toon', 'cyl', '#4aa83a', tx / 2, (0.08 + ty) / 2, tz / 2, 0.014, L, 0.014, 0, -a, -t);
      put('toon', 'sph', i % 2 ? '#4ab83a' : '#62cc44', tx, ty, tz, ripe ? 0.09 : 0.065, ripe ? 0.05 : 0.04, ripe ? 0.09 : 0.065);
    }
    if (ripe) put('toon', 'sph', '#ff8a2a', 0, 0.09, 0, 0.15, 0.13, 0.15);
  } else if (k === 'wheat') {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = 0.06 + (i % 3) * 0.07, x = Math.cos(a) * r, z = Math.sin(a) * r, h = (ripe ? 0.72 : 0.44) + (hash(i, st, 602) - 0.5) * 0.12;
      put('toon', 'cyl', ripe ? '#e0c060' : '#8ad04a', x, h / 2, z, 0.018, h, 0.018);
      if (ripe) put('toon', 'sph', '#f4d26a', x, h + 0.06, z, 0.045, 0.11, 0.045);
      else put('toon', 'sph', '#7ac844', x + Math.cos(a) * 0.06, h * 0.45, z + Math.sin(a) * 0.06, 0.07, 0.025, 0.04, 0, -a, 0.6);
    }
  } else {
    for (let i = 0; i < 6; i++) { const a = i * 1.05; put('toon', 'sph', i % 2 ? '#3f9a36' : '#4fb03e', Math.cos(a) * 0.18, 0.08, Math.sin(a) * 0.18, ripe ? 0.19 : 0.15, 0.06, ripe ? 0.19 : 0.15); }
    if (!ripe) put('toon', 'sph', '#c8d84a', 0.05, 0.1, -0.05, 0.08);
    else {
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; put('toon', 'sph', i % 2 ? '#ff8a1a' : '#f47a14', Math.cos(a) * 0.1, 0.2, Math.sin(a) * 0.1, 0.12, 0.16, 0.12); }
      put('toon', 'cyl', '#5a7a2a', 0, 0.4, 0, 0.035, 0.12, 0.035);
    }
  }
}
const BUILD_MODELS = {
  altar() {
    put('toon', 'box', '#a8a296', 0, 0.1, 0, 1.8, 0.2, 1.8);
    put('toon', 'box', '#bcb6aa', 0, 0.3, 0, 1.3, 0.2, 1.3);
    put('toon', 'cyl', '#d8d2c4', 0, 0.75, 0, 0.3, 0.7, 0.3);
    put('toon', 'cyl', '#bcb6aa', 0, 1.14, 0, 0.42, 0.12, 0.42);
    put('glow', 'oct', '#5affd8', 0, 1.6, 0, 0.24, 0.42, 0.24);
    put('glow', 'tor', '#5affd8', 0, 0.42, 0, 0.85, 0.85, 0.12, Math.PI / 2);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      put('toon', 'cyl', '#f4ecd8', sx * 0.55, 0.51, sz * 0.55, 0.05, 0.22, 0.05);
      put('glow', 'sph', '#ffc040', sx * 0.55, 0.67, sz * 0.55, 0.04, 0.065, 0.04);
    }
    put('toon', 'cyl', '#8a5a36', 0.45, 0.44, 0.62, 0.16, 0.08, 0.16);
  },
  clubhouse() {
    const W = 2.6, D = 2.3, H = 1.55, f = D / 2;
    put('toon', 'box', '#8c8478', 0, 0.12, 0, W + 0.2, 0.25, D + 0.2);
    put('toon', 'box', '#d8a46a', 0, 0.25 + H / 2, 0, W, H, D);
    for (let i = 0; i < 6; i++) put('toon', 'box', '#a87444', -W / 2 + 0.25 + i * 0.43, 0.25 + H / 2, f + 0.005, 0.03, H, 0.02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put('toon', 'box', '#7a4a28', sx * W / 2, 0.25 + H / 2, sz * D / 2, 0.16, H + 0.05, 0.16);
    const run = D / 2 + 0.35;
    for (const k of [-1, 1]) put('toon', 'box', '#c4553a', 0, 0.25 + H + D / 4, k * run / 2 * 0.98, W + 0.5, 0.14, run * Math.SQRT2 * 0.98, -k * Math.PI / 4, 0, 0);
    put('toon', 'box', '#d8a46a', 0, 0.25 + H, 0, W - 0.04, D / Math.SQRT2, D / Math.SQRT2, Math.PI / 4, 0, 0); // gables
    put('toon', 'box', '#9a948a', 0.75, 0.25 + H + 0.9, -0.3, 0.3, 0.7, 0.3); // chimney
    put('toon', 'box', '#7a4428', -0.35, 0.78, f + 0.03, 0.62, 1.05, 0.06); // door
    put('toon', 'sph', '#ffcf3a', -0.12, 0.8, f + 0.08, 0.035);
    put('toon', 'cyl', '#f4e2b8', -0.35, 1.62, f + 0.05, 0.28, 0.05, 0.28, Math.PI / 2, 0, 0);
    put('toon', 'cyl', '#f4f6f0', -0.35, 1.62, f + 0.07, 0.2, 0.06, 0.2, Math.PI / 2, 0, 0);
    put('toon', 'box', '#6a4426', 0.65, 1.15, f + 0.03, 0.62, 0.55, 0.06); // window
    put('glow', 'box', '#ffe2a0', 0.65, 1.15, f + 0.04, 0.48, 0.42, 0.06);
    put('toon', 'box', '#7a4428', 0.65, 0.82, f + 0.15, 0.5, 0.2, 0.25);
    for (let i = 0; i < 4; i++) put('toon', 'sph', ['#ff6ad5', '#ffd23a', '#5ab4ff', '#ffffff'][i], 0.47 + i * 0.12, 0.95, f + 0.15, 0.06);
    put('toon', 'box', '#a8a296', -0.35, 0.06, f + 0.32, 1.0, 0.12, 0.45); // step
    put('toon', 'box', '#b0703e', 0.75, 0.32, f + 0.45, 0.9, 0.08, 0.3); // bench
    for (const bx of [0.4, 1.1]) put('toon', 'box', '#7a4428', bx, 0.15, f + 0.45, 0.06, 0.3, 0.25);
    put('glow', 'sph', '#ffd890', -0.85, 1.32, f + 0.3, 0.09);
    put('toon', 'cyl', '#3a3640', -W / 2 + 0.3, 0.25 + H + 1.25, 0, 0.025, 0.9, 0.025); // flag
    put('toon', 'box', '#f4f6f0', -W / 2 + 0.56, 0.25 + H + 1.52, 0, 0.5, 0.32, 0.03);
  },
  scarecrow() {
    put('toon', 'cyl', '#7a4428', 0, 0.9, 0, 0.05, 1.8, 0.05);
    put('toon', 'box', '#7a4428', 0, 1.35, 0, 1.2, 0.06, 0.06);
    put('toon', 'box', '#4a7ae0', 0, 1.2, 0, 0.5, 0.55, 0.3);
    put('toon', 'sph', '#f0d890', 0, 1.75, 0, 0.2);
    put('toon', 'cyl', '#c8a048', 0, 1.9, 0, 0.32, 0.06, 0.32);
    put('toon', 'cyl', '#c8a048', 0, 2.02, 0, 0.18, 0.22, 0.18);
  },
};
const MODEL_CACHE = {};
const model = (key, fn) => (MODEL_CACHE[key] ||= buildGroup(fn)).clone();
const GHOST_OK = new THREE.MeshBasicMaterial({ color: '#7aff6a', transparent: true, opacity: 0.45, depthWrite: false });
const GHOST_BAD = new THREE.MeshBasicMaterial({ color: '#ff5a5a', transparent: true, opacity: 0.45, depthWrite: false });

// one group per plot, rebuilt whenever its crops change stage or its buildings change
// decor crop strips: ripe carrot / pumpkin rows, drawn once as one merged batch
let decorCrops = 0;
scene.add(buildGroup(() => (A.plots || []).filter((p) => p[4] === 'crops').forEach(([x1, y1, x2, y2]) => {
  for (let z = y1 + 1.5, row = 0; z < y2 + 0.6; z += 1, row++) for (let x = x1 + 1.5; x < x2 + 0.6; x += 1) {
    at(x, z, hash(Math.round(x), Math.round(z), 604) * 6.28);
    cropBuild(row % 2 ? 'pumpkin' : 'carrot', 3);
    decorCrops++;
  }
})));
const plotViews = new Map();
PLOTS.forEach((p) => {
  const sign = buildGroup(() => {
    put('toon', 'cyl', '#7a4428', 0, 0.75, 0, 0.06, 1.5, 0.06);
    put('toon', 'box', '#b0703e', 0, 1.35, 0, 1.5, 0.6, 0.1);
    put('toon', 'box', '#e8c890', 0, 1.35, 0.06, 1.35, 0.45, 0.03);
  });
  sign.position.set(p.sign.x, 0, p.sign.z);
  if (p.side === 'n') sign.rotation.y = Math.PI;
  scene.add(sign);
  const tag = document.createElement('div');
  tag.className = 'tag wood plot';
  labelsEl.appendChild(tag);
  plotViews.set(p.id, { group: null, sig: '', tag, label: '', blocked: [] });
});
function plotSig(f) {
  if (!f) return '';
  const now = Date.now();
  return f.owner + '|' + Object.entries(f.crops || {}).map(([k, c]) => k + c.k + stageOf(cropProgress(f, c, now))).join() + '|' + (f.builds || []).map((b) => b.k + b.i + b.j + b.r).join();
}
function rebuildPlot(p, f) {
  const v = plotViews.get(p.id);
  if (v.group) scene.remove(v.group);
  v.blocked.forEach(([x, y]) => { blocked[y][x] = false; });
  v.blocked = [];
  const g = new THREE.Group();
  if (f) {
    const now = Date.now();
    for (const [key, c] of Object.entries(f.crops || {})) {
      if (!CROPS[c.k]) continue;
      const [i, j] = key.split(',').map(Number), st = stageOf(cropProgress(f, c, now)), m = model(c.k + st, () => cropBuild(c.k, st));
      m.position.set(p.i0 + i + 0.5, 0, p.j0 + j + 0.5);
      m.rotation.y = hash(i, j, 603) * 6.28;
      g.add(m);
    }
    for (const b of f.builds || []) {
      const it = BUILDS[b.k];
      if (!it) continue;
      const m = model(b.k, BUILD_MODELS[b.k]);
      m.position.set(p.i0 + b.i + it.size / 2, 0, p.j0 + b.j + it.size / 2);
      m.rotation.y = (b.r || 0) * Math.PI / 2;
      g.add(m);
      for (let y = b.j; y < b.j + it.size; y++) for (let x = b.i; x < b.i + it.size; x++) {
        const bx = p.i0 + x, by = p.j0 + y;
        if (!blocked[by][bx]) { blocked[by][bx] = true; v.blocked.push([bx, by]); }
      }
    }
  }
  scene.add(g);
  v.group = g;
}

// ---- HUD: seed bar on your plot, build bar in build mode, owner signs
function renderSeedBar() {
  $('seedBar').innerHTML = '<div class="h">SEEDS</div>' + SEEDS.map((k, n) => {
    const c = CROPS[k], have = field.bag[k + '_seed'] || 0, g = c.grow / FAST;
    return `<div class="seed ${k === selSeed ? 'on' : ''}"><kbd>${n + 1}</kbd><div class="e">${c.emoji}</div><b>${c.name}</b><i>ready in ${g >= 60 ? g / 60 + ' hour' : g >= 1 ? g + ' min' : Math.round(g * 60) + ' s'}</i><span class="n">x${have}</span></div>`;
  }).join('');
}
function renderBuildBar() {
  $('buildBar').innerHTML = BAR.map((k, n) => {
    if (k.startsWith('block:')) {
      const b = BLOCKS[k.slice(6)], have = field.bag[k.replace(':', '_')] || 0;
      return `<div class="seed ${k === building.k ? 'on' : ''}"><kbd>${n + 1}</kbd><div class="e">${b.emoji}</div><b>${b.name}</b><i>block${b.tall ? ' &middot; 2 tall' : ''}</i><span class="n">x${have}</span></div>`;
    }
    const it = BUILDS[k], count = myFarm.builds.filter((b) => b.k === k).length;
    return `<div class="seed ${k === building.k ? 'on' : ''}"><kbd>${n + 1}</kbd><div class="e">${it.emoji}</div><b>${it.name}</b><i>${it.size} x ${it.size} &middot; ${it.about}</i><span class="n">${count >= it.max ? 'max built' : it.cost + ' coins'}</span></div>`;
  }).join('');
  const on = $('buildBar').querySelector('.on'); // phones: keep the picked item in view
  if (on && $('buildBar').scrollWidth > $('buildBar').clientWidth) $('buildBar').scrollLeft = on.offsetLeft - 8;
}
// Blocks: one InstancedMesh per block type per plot. Geometry origin is the cell centre
// (a door's panel reaches up into the cell above).
const blockTex = (draw) => { const c = canvasOf(64, 64), x = c.getContext('2d'); draw(x); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t; };
const BLOCK_LOOK = {
  planks: () => toon({ map: blockTex((x) => { for (let r = 0; r < 4; r++) { x.fillStyle = ['#c8925e', '#bb8654', '#d09a64', '#c08a58'][r]; x.fillRect(0, r * 16, 64, 16); x.fillStyle = '#7a4a28'; x.fillRect(0, r * 16 + 15, 64, 1); x.fillRect((r * 23) % 64, r * 16, 1, 16); } }) }),
  stone: () => toon({ map: blockTex((x) => { x.fillStyle = '#7e7a74'; x.fillRect(0, 0, 64, 64); for (let r = 0; r < 4; r++) for (let c = -1; c < 3; c++) { x.fillStyle = ['#b4b0a8', '#a8a49c', '#bcb8b0'][(r + c + 3) % 3]; x.fillRect(c * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14); } }) }),
  grass: () => [0, 1, 2, 3, 4, 5].map((f) => (f === 2 ? toon({ color: '#7cbf4a' }) : f === 3 ? toon({ color: '#a87e52' }) : toon({ map: blockTex((x) => { x.fillStyle = '#c49a68'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#b08856'; x.fillRect(0, 40, 64, 10); x.fillStyle = '#7cbf4a'; x.fillRect(0, 0, 64, 14); x.fillStyle = '#4f8f2e'; x.fillRect(0, 14, 64, 4); }) }))),
  glass: () => toon({ color: '#cfeeff', transparent: true, opacity: 0.45, depthWrite: false }),
  roof: () => toon({ map: blockTex((x) => { x.fillStyle = '#a8402c'; x.fillRect(0, 0, 64, 64); for (let r = 0; r < 4; r++) { x.fillStyle = r % 2 ? '#c4553a' : '#cc6044'; x.fillRect(0, r * 16, 64, 13); } }) }),
  door: () => toon({ map: blockTex((x) => { x.fillStyle = '#8a5230'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#6a3a20'; for (let c = 0; c < 4; c++) x.fillRect(c * 16, 0, 2, 64); x.fillStyle = '#ffcf3a'; x.fillRect(50, 30, 6, 6); }) }),
};
const BLOCK_GEO = {}, BLOCK_MAT = {};
function blockGeo(t) {
  if (BLOCK_GEO[t]) return BLOCK_GEO[t];
  let g;
  if (BLOCKS[t].shape === 'slope') { // a wedge rising toward +z (rotated by r)
    const P0 = [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5]];
    const tris = [[0, 2, 1], [0, 3, 2], [3, 4, 5], [3, 5, 2], [0, 1, 5], [0, 5, 4], [0, 4, 3], [1, 2, 5]];
    const uv = [[0, 0], [1, 0], [1, 1]];
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((tr) => tr.flatMap((n) => P0[n])), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap(() => uv.flat()), 2));
    g.computeVertexNormals();
  } else if (BLOCKS[t].shape === 'door') {
    g = new THREE.BoxGeometry(0.86, 1.96, 0.12).translate(0, 0.48, 0);
  } else g = new THREE.BoxGeometry(1, 1, 1);
  return (BLOCK_GEO[t] = g);
}
const blockMat = (t) => (BLOCK_MAT[t] ||= BLOCK_LOOK[t]());
const BM = new THREE.Matrix4(), BQ = new THREE.Quaternion(), BV = new THREE.Vector3(), BS = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3(0, 0, 0), HINGE_A = new THREE.Matrix4().makeTranslation(-0.43, 0, 0), HINGE_B = new THREE.Matrix4().makeTranslation(0.43, 0, 0), SWING = new THREE.Matrix4();
// One block's instance matrix: hidden blocks shrink to nothing; a door swings on its left edge.
function writeBlock(p, e, hide, ang) {
  BM.compose(BV.set(p.i0 + e.i + 0.5, e.k + 0.5, p.j0 + e.j + 0.5), BQ.setFromAxisAngle(UP, e.r * Math.PI / 2), hide ? ZERO : BS);
  if (ang) BM.multiply(HINGE_A).multiply(SWING.makeRotationY(ang)).multiply(HINGE_B);
  e.mesh.setMatrixAt(e.n, BM);
  e.mesh.instanceMatrix.needsUpdate = true;
}
// Indoors (third person): hide the roof over you and anything between the camera and your head.
const hiddenBlocks = new Set(); // 'plotId:i,j,k'
const SEG = new THREE.Vector3();
function updateIndoor(dt) {
  const want = new Set();
  const p = blockPlotAt(P.x, P.z);
  if (p && farms.get(p.id) && !(typeof firstPerson !== 'undefined' && firstPerson)) {
    const vox = voxOf(p), lx = P.x - p.i0, lz = P.z - p.j0, ci = Math.floor(lx), cj = Math.floor(lz);
    let roofK = -1;
    for (let k = 0; k < MAX_H && roofK < 0; k++) if (k + 1 > P.y + 1.6 && k <= P.y + 4 && vox.get(ci, cj, k)) roofK = k;
    if (roofK >= 0) vox.forEach((i, j, k) => { if (k >= roofK && Math.hypot(i + 0.5 - lx, j + 0.5 - lz) <= 4) want.add(`${p.id}:${i},${j},${k}`); });
    const hx = lx, hy = P.y + 1.4, hz = lz, cx = camera.position.x - p.i0, cy = camera.position.y, cz = camera.position.z - p.j0;
    const len = Math.hypot(cx - hx, cy - hy, cz - hz);
    for (let d = 0.6; d < len; d += 0.25) {
      SEG.set(hx + (cx - hx) * d / len, hy + (cy - hy) * d / len, hz + (cz - hz) * d / len);
      const i = Math.floor(SEG.x), j = Math.floor(SEG.z), k = Math.floor(SEG.y);
      if (k >= 0 && k < MAX_H && vox.get(i, j, k)) { const c = vox.get(i, j, k); want.add(`${p.id}:${i},${j},${c.upper ? k - 1 : k}`); }
    }
  }
  const changed = new Set([...want].filter((k) => !hiddenBlocks.has(k)).concat([...hiddenBlocks].filter((k) => !want.has(k))));
  hiddenBlocks.clear();
  want.forEach((k) => hiddenBlocks.add(k));
  for (const key of changed) {
    const [id, cell] = key.split(':'), q = plotOf(+id), v = plotViews.get(+id), e = v && v.entries && v.entries.get(cell);
    if (e) writeBlock(q, e, want.has(key), (v.doorAng && v.doorAng.get(cell)) || 0);
  }
  // doors swing open while any hero is close
  for (const q of PLOTS) {
    const v = plotViews.get(q.id);
    for (const e of (v && v.doors) || []) {
      const dx = q.i0 + e.i + 0.5, dz = q.j0 + e.j + 0.5;
      const open = [P, ...ghosts.values()].some((h) => Math.hypot(h.x - dx, h.z - dz) < 1.3 && Math.abs(h.y - e.k) < 2);
      const cur = v.doorAng.get(e.key) || 0, target = open ? -Math.PI / 2 * 0.9 : 0, next = cur + (target - cur) * Math.min(1, dt * 12);
      if (Math.abs(next - cur) > 1e-3) { v.doorAng.set(e.key, next); writeBlock(q, e, hiddenBlocks.has(`${q.id}:${e.key}`), next); }
    }
  }
}
function rebuildBlocks(p) {
  const v = plotViews.get(p.id);
  (v.blockMeshes || []).forEach((m) => { scene.remove(m); m.dispose(); });
  v.blockMeshes = [];
  v.blockLists = {};
  v.entries = new Map(); // 'i,j,k' -> { t, n, i, j, k, r, mesh }
  v.doors = [];
  v.doorAng ||= new Map();
  if (!farms.get(p.id)) return;
  voxOf(p).forEach((i, j, k, t, r) => (v.blockLists[t] ||= []).push([i, j, k, r]));
  for (const [t, list] of Object.entries(v.blockLists)) {
    const im = new THREE.InstancedMesh(blockGeo(t), blockMat(t), list.length);
    list.forEach(([i, j, k, r], n) => {
      const e = { t, n, i, j, k, r, mesh: im, key: `${i},${j},${k}` };
      v.entries.set(e.key, e);
      if (t === 'door') v.doors.push(e);
      writeBlock(p, e, hiddenBlocks.has(`${p.id}:${e.key}`), v.doorAng.get(e.key) || 0);
    });
    im.castShadow = !BLOCKS[t].see;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    scene.add(im);
    v.blockMeshes.push(im);
  }
}
let farmTick = 0, seedBarSig = '';
function updateFarm(dt, now) {
  if (!PLOTS.length) return;
  updateIndoor(dt);
  if ((farmTick -= dt) <= 0) {
    farmTick = 0.5;
    for (const p of PLOTS) {
      const f = farms.get(p.id), v = plotViews.get(p.id), sig = plotSig(f);
      if (sig !== v.sig || !v.group) { v.sig = sig; rebuildPlot(p, f); }
      const bsrc = (f && f.blocks) || '';
      if (bsrc !== v.blocksSrc) { v.blocksSrc = bsrc; rebuildBlocks(p); }
      const head = f ? `${f.owner}'s Farm` : 'FOR LEASE', sub = f ? `Plot ${p.id}${boosted(f) ? ' \u00B7 altar glowing' : ''}` : `Plot ${p.id} \u00B7 7 days, free`;
      const label = head + '|' + sub;
      if (v.label !== label) { // the owner's name goes in as text, never markup
        v.label = label;
        const small = document.createElement('small');
        small.textContent = sub;
        v.tag.textContent = head;
        v.tag.appendChild(small);
        v.tag.classList.toggle('free', !f);
      }
    }
  }
  for (const p of PLOTS) {
    const v = plotViews.get(p.id), pos = Math.hypot(P.x - p.sign.x, P.z - p.sign.z) < 18 ? toScreen(p.sign.x, 2.2, p.sign.z) : null;
    v.tag.hidden = !pos;
    if (pos) v.tag.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
  }
  const mine = myFarm && onPlot(plotOf(myFarm.id));
  if (building && !mine) setBuilding(false);
  if (TOUCH) { // phone buttons for building
    const show = (id, on) => { if ($(id).hidden === on) $(id).hidden = !on; };
    show('buildBtn', !!mine);
    show('nextBtn', !!building); show('rotBtn', !!building); show('breakBtn', blockMode());
    const bl = building ? '\u2714 Done' : '\u{1F528} Build';
    if ($('buildBtn').dataset.l !== bl) { $('buildBtn').dataset.l = bl; $('buildBtn').textContent = bl; }
    $('breakBtn').classList.toggle('on', tapMode === 'break');
  }
  $('seedBar').hidden = !mine || !!building;
  const ss = mine ? selSeed + SEEDS.map((k) => field.bag[k + '_seed'] || 0).join() : '';
  if (mine && ss !== seedBarSig) { seedBarSig = ss; renderSeedBar(); }
  if (building && blockMode()) {
    const a = aimBlock(), t = blockType();
    if (!building.ghost) { building.ghost = new THREE.Mesh(blockGeo(t), GHOST_OK); scene.add(building.ghost); }
    building.ghost.visible = !!a;
    if (a) {
      const p = plotOf(myFarm.id);
      building.ghost.position.set(p.i0 + a.place[0] + 0.5, a.place[2] + 0.5, p.j0 + a.place[1] + 0.5);
      building.ghost.rotation.y = building.r * Math.PI / 2;
      building.ghost.material = a.why ? GHOST_BAD : GHOST_OK;
    }
  } else if (building) {
    const t = buildTarget(), it = BUILDS[building.k];
    if (!building.ghost) {
      building.ghost = model(building.k, BUILD_MODELS[building.k]);
      building.ghost.traverse((o) => { if (o.isMesh) o.castShadow = false; });
      scene.add(building.ghost);
    }
    building.ghost.position.set(t.p.i0 + t.i + it.size / 2, 0.02, t.p.j0 + t.j + it.size / 2);
    building.ghost.rotation.y = building.r * Math.PI / 2;
    const mat = t.why ? GHOST_BAD : GHOST_OK;
    building.ghost.traverse((o) => { if (o.isMesh) o.material = mat; });
  }
  if (building) {
    const txt = `BUILD MODE · Plot ${myFarm.id} · ${REALM.fmt(field.coins)} coins`;
    if ($('buildMode').textContent !== txt) $('buildMode').textContent = txt;
  }
}
// chat commands for clubhouse owners: /invite name, /kick name, /members
function showClubOwner() { const f = farms.get(+PLOT_Q); if (f) { $('areaTitle').textContent = `${f.owner}'s Clubhouse`; document.title = `${f.owner}'s Clubhouse \u00B7 Kingdom Realm`; } }
function farmCommand(txt) {
  const [cmd, ...rest] = txt.trim().split(/\s+/), who = rest.join(' ');
  if (!['/invite', '/kick', '/members', '/leaveplot'].includes(cmd)) return false;
  if (!myFarm) { chatLine('', 'You need a plot (and a clubhouse) first.', true); return true; }
  if (cmd === '/leaveplot') { leavePlot(); return true; }
  myFarm.members ||= [];
  if (cmd === '/invite' && who && !myFarm.members.includes(who)) { myFarm.members.push(who); farmChanged(); }
  if (cmd === '/kick') { myFarm.members = myFarm.members.filter((m) => m !== who); farmChanged(); }
  chatLine('', `Clubhouse members: ${myFarm.members.length ? myFarm.members.join(', ') : 'nobody yet (type /invite name)'}`, true);
  return true;
}
if (CLUB) {
  showClubOwner();
  chatLine('', myFarm && myFarm.id === +PLOT_Q ? 'Your clubhouse. Type /invite name in chat to let a friend in (/kick name, /members).' : 'Welcome in! Walk out the door to go back to the Avenues.', true);
}

/* ---------- input: keyboard, drag to look, touch joystick on the left half ----------
   Sendy Universe's keys (see "moving like Sendy Universe" and "fighting" above): WASD /
   arrows, Shift run, Space jump / fly, S+Space or C pound, W W nitro, E or Enter use, Esc closes,
   / chat, H hints. Fighting: J or a click swings, K or a right-click casts, Q dodges, R guards,
   Tab or a middle click locks on, 1 2 3 potions. Also B bag, V view, L auto-aim, U run toggle,
   N smoke bomb, Z X tilt, G build on your plot. */
const keys = {};
const touchHold = { up: false, down: false }; // ⤒ and ⬇ held (flight's climb and descent)
/* A gamepad (standard mapping): left stick moves (full tilt runs; flicked forward twice, nitro),
   right stick looks, A jump (double-tap flies; held climbs), B pound (flying: held comes down),
   X use, Y dodge, LB guard, RB nitro, LT cast, RT swing, R3 lock-on, D-pad up a potion, Start the bag. */
const pad = { on: false, fx: 0, fy: 0, run: false, a: false, b: false, fwd: false, prev: [] };
function pollPad(dt, now) {
  const list = navigator.getGamepads ? navigator.getGamepads() : null;
  let gp = null;
  if (list) for (let i = 0; i < list.length; i++) if (list[i] && list[i].connected) { gp = list[i]; break; }
  if (!gp) { if (pad.on) { pad.on = pad.run = pad.a = pad.b = false; pad.fx = pad.fy = 0; } return; }
  const dz = (v) => (Math.abs(v || 0) < 0.18 ? 0 : v);
  const lx = dz(gp.axes[0]), ly = dz(gp.axes[1]), rx = dz(gp.axes[2]), ry = dz(gp.axes[3]);
  pad.on = true; pad.fx = lx; pad.fy = -ly; pad.run = Math.hypot(lx, ly) > 0.92;
  const fwd = -ly > 0.85;
  if (fwd && !pad.fwd) forwardTap(now / 1000);
  pad.fwd = fwd;
  if (rx || ry) {
    camYaw -= rx * 2.6 * dt;
    if (mouseLook()) fpPitch = clamp(fpPitch - ry * 1.6 * dt, -1.3, 1.3); else camPitchT = clamp(camPitchT + ry * 1.6 * dt, 0.05, 1.35);
    lastDrag = now;
  }
  const btn = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
  const press = (i) => btn(i) && !pad.prev[i];
  pad.a = btn(0); pad.b = btn(1);
  if (!chatOpen) {
    if (modal) { if (press(1) || press(9)) closeModal(); }
    else {
      if (press(0)) jump(now / 1000);
      if (press(1) && !move.flying) pound();
      if (press(2) && action) action.run();
      if (press(3)) dodge();
      if (press(4)) guardUp();
      if (press(5)) startNitro();
      if (press(6)) cast();
      if (press(7)) swingDown('pad');
      if (pad.prev[7] && !btn(7)) swingUp('pad');
      if (press(9)) toggleBag();
      if (press(11)) toggleLock();
      if (press(12)) usePotionKey('Digit1');
    }
  }
  for (let i = 0; i < gp.buttons.length; i++) pad.prev[i] = btn(i);
}
const typingIn = (t) => !!(t && t.closest && t.closest('input, textarea, select, [contenteditable]'));
const POTION_KEYS = { Digit1: ['health_potion', 'apple'], Digit2: ['big_potion'], Digit3: ['smoke_bomb'] };
function usePotionKey(code) {
  const id = POTION_KEYS[code].find((k) => field.bag[k] > 0);
  if (id) useItem(id); else floatText(P.x, 2, P.z, `No ${nameOf(POTION_KEYS[code][0])}`, '#9ad8ff');
}
function toggleHints(on) {
  const el = document.querySelector('.help');
  const show = on === undefined ? el.classList.contains('off') : on;
  el.classList.toggle('off', !show);
  try { localStorage.setItem('realm_hints', show ? 'on' : 'off'); } catch (e) {}
}
try { if (localStorage.getItem('realm_hints') === 'off') document.querySelector('.help').classList.add('off'); } catch (e) {}
// a double-tap of A (or ←) sidesteps left, of D (or →) right: the dodge roll, i-frames and all (the other side pressed
// in between starts a new pair)
const tapL = doubler(), tapR = doubler();
const sideKey = (c) => (c === 'KeyA' || c === 'ArrowLeft' ? -1 : c === 'KeyD' || c === 'ArrowRight' ? 1 : 0);
addEventListener('keydown', (e) => {
  if (chatOpen || typingIn(e.target)) return; // typing: the chat box handles its own keys
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return; // key repeats never count
  if ((e.code === 'Slash' || e.code === 'KeyT') && !modal) { e.preventDefault(); openChat(); return; }
  if (e.code !== 'Escape' && e.code !== 'KeyB' && e.code !== 'Tab' && e.code !== 'KeyH') grabMouse();
  if (modal) { if (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Enter') closeModal(); return; } // a shop / crafting panel is open
  const at = e.timeStamp / 1000; // taps are timed by their own stamps, not by when a busy frame got to them
  if (e.code === 'KeyU') setSprint(!sprintOn);
  else if (sprintOn && (e.code === 'ShiftLeft' || e.code === 'ShiftRight')) { setSprint(false); shiftCancel = true; }
  if (e.code === 'Space') { if ((keys.KeyS || keys.ArrowDown) && airborne() && !move.flying) pound(); else jump(at); }
  if (e.code === 'KeyC' && !move.flying) pound();
  if (e.code === 'KeyW' || e.code === 'ArrowUp') forwardTap(at);
  const side = sideKey(e.code);
  if (side < 0) { tapR.forget(); if (tapL(true, at)) dodge(-1); }
  if (side > 0) { tapL.forget(); if (tapR(true, at)) dodge(1); }
  if (e.code === 'KeyJ' || e.code === 'Quote') swingDown('key');
  if (e.code === 'KeyK') cast();
  if (e.code === 'Semicolon') swing('L');
  if (e.code === 'KeyQ') dodge();
  if (e.code === 'KeyR' && !building) guardUp();
  if (e.code === 'Tab') toggleLock();
  if (e.code === 'KeyH') toggleHints();
  if (e.code === 'KeyN') useItem('smoke_bomb');
  if (e.code === 'KeyB') toggleBag();
  if (e.code === 'KeyV') cycleView();
  if (e.code === 'KeyL') setAutoAim(!autoAim);
  if ((e.code === 'KeyE' || e.code === 'Enter' || e.code === 'KeyF') && action) action.run();
  if (e.code === 'Escape') { toggleBag(false); if (lockOn) toggleLock(); }
  if (!farmKey(e.code) && POTION_KEYS[e.code]) usePotionKey(e.code);
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  const side = sideKey(e.code);
  if (side < 0 && !keys.KeyA && !keys.ArrowLeft) tapL(false);
  if (side > 0 && !keys.KeyD && !keys.ArrowRight) tapR(false);
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') shiftCancel = false;
  if (e.code === 'KeyJ' || e.code === 'Quote') swingUp('key');
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; tapL(false); tapR(false); });
let drag = null, joy = null, pinch = null;
const touches = new Map(); // touch pointers on the canvas, for two-finger pinch zoom
const span = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
const joyRing = $('joyRing'), joyKnob = joyRing.firstElementChild;
let stickFwd = false; // the stick pushed right forward: two flicks within 0.3 s are nitro
const endJoy = () => { joy = null; joyRing.hidden = true; stickFwd = false; };
canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { // second finger: pinch, so neither steering nor looking
      endJoy(); drag = null; canvas.classList.remove('drag');
      pinch = { span: span(), dist: camDistT };
      return;
    }
    if (pinch) return;
  }
  if (e.pointerType === 'touch' && e.clientX < innerWidth / 2 && !joy) {
    joy = { id: e.pointerId, sx: e.clientX, sy: e.clientY, fx: 0, fy: 0 };
    joyRing.hidden = false; joyRing.style.left = e.clientX + 'px'; joyRing.style.top = e.clientY + 'px'; joyKnob.style.transform = '';
    return;
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.classList.add('drag');
});
canvas.addEventListener('pointerdown', (e) => {
  // Laptop: click the game and the trackpad (or mouse) steers the camera in every view — but not
  // while building in third person, where you point at the soil with the cursor
  if ((mouseLook() || (laptop && !building)) && e.pointerType === 'mouse' && !document.pointerLockElement && !modal && !chatOpen) try { canvas.requestPointerLock(); } catch (err) {}
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  camYaw -= e.movementX * 0.0025;
  if (mouseLook()) fpPitch = clamp(fpPitch - e.movementY * 0.0025, -1.3, 1.3);
  else camPitchT = clamp(camPitchT + e.movementY * 0.003, 0.05, 1.35); // third person: tilt the chase camera
});
canvas.addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) { if (touches.size >= 2) camDistT = clamp(pinch.dist * pinch.span / span(), 3, 18); return; }
  if (joy && e.pointerId === joy.id) {
    const dx = e.clientX - joy.sx, dy = e.clientY - joy.sy, d = Math.max(30, Math.hypot(dx, dy));
    joy.fx = dx / d; joy.fy = -dy / d;
    const fwd = joy.fy > 0.8 && Math.hypot(dx, dy) > 40;
    if (fwd && !stickFwd) forwardTap(e.timeStamp / 1000);
    stickFwd = fwd;
    const k = Math.min(50, Math.hypot(dx, dy)) / (Math.hypot(dx, dy) || 1);
    joyKnob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  } else if (drag && e.pointerId === drag.id) {
    camYaw -= (e.clientX - drag.x) * 0.006;
    camPitchT = Math.max(0.05, Math.min(1.35, camPitchT + (e.clientY - drag.y) * 0.004));
    if (mouseLook()) fpPitch = clamp(fpPitch - (e.clientY - drag.y) * 0.004, -1.3, 1.3);
    drag.x = e.clientX; drag.y = e.clientY;
    lastDrag = performance.now();
  }
});
const endPointer = (e) => {
  touches.delete(e.pointerId);
  if (pinch && touches.size < 2) pinch = null;
  if (joy && e.pointerId === joy.id) endJoy();
  if (drag && e.pointerId === drag.id) { drag = null; canvas.classList.remove('drag'); }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); camDistT = Math.max(3, Math.min(18, camDistT + e.deltaY * 0.006)); }, { passive: false });
// mouse buttons: a click swings, a right-click casts, a middle click locks on. A drag still turns
// the camera, and in build mode clicks place and break blocks instead.
{
  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.button === 1) { e.preventDefault(); toggleLock(); return; }
    if (document.pointerLockElement === canvas && !blockMode()) { if (e.button === 0) swingDown('lock'); else if (e.button === 2) cast(); return; }
    down = { x: e.clientX, y: e.clientY, t: performance.now(), b: e.button };
    if (e.button === 0 && !blockMode()) swingDown('free'); // held still, a click charges; a drag only turns the camera
  });
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.button === 0 && hold.on && hold.src === 'lock') { swingUp('lock'); return; }
    if (!down) return;
    const d = down;
    down = null;
    const dragged = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6;
    if (d.b === 0 && hold.on && hold.src === 'free') { if (dragged || blockMode() || modal || chatOpen) hold.on = false; else if (performance.now() - d.t > 300) { swingUp('free'); return; } else hold.on = false; }
    if (blockMode() || modal || chatOpen || dragged || performance.now() - d.t > 300) return;
    if (d.b === 0) swing('R'); else if (d.b === 2) cast();
  });
}
// touch: ⚔ swing, ✨ cast, 🌀 dodge, 🎯 lock-on, ⚡ nitro, ⬇ pound (held while flying: down), ⤒ jump
// (a double-tap flies; held while flying: up). The stick is wherever the left thumb lands.
const fightBtn = (id, fn) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(e); });
const holdBtn = (id, key, fn) => {
  $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); touchHold[key] = true; fn(e); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $(id).addEventListener(ev, () => { touchHold[key] = false; });
};
fightBtn('attackBtn', () => swingDown('touch'));
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('attackBtn').addEventListener(ev, () => swingUp('touch'));
fightBtn('castBtn', () => cast());
fightBtn('dodgeBtn', () => dodge());
fightBtn('lockBtn', () => toggleLock());
fightBtn('nitroBtn', () => startNitro());
holdBtn('jumpBtn', 'up', (e) => jump(e.timeStamp / 1000));
holdBtn('poundBtn', 'down', () => { if (!move.flying) pound(); });
$('sailBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); if (action) action.run(); });
$('shopClose').addEventListener('click', closeModal);
$('shopTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b && modal) { modal.tab = b.dataset.tab; renderModal(); } });
$('shopList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  shopAct.n = b.dataset.act === 'buy' ? b.dataset.n : undefined; // how many to buy (x5 buttons)
  shopAct(b.dataset.act, b.dataset.id, b.dataset.price || b.dataset.n || b.dataset.slot);
});
$('bagGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-use]'); if (b) useItem(b.dataset.use); });
$('gearBtn').addEventListener('click', openArmory);
$('camBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); cycleCam(); });
// 🎵 the zen score's volume in three steps: on, quiet, off (the same setting as Settings → Music in the Universe)
import('/js/sfx.js').then(({ setVolume, getVolume }) => {
  const btn = $('musicBtn'), show = (v) => { btn.innerHTML = v <= 0 ? '&#128263;' : v < 0.4 ? '&#128265;' : '&#127925;'; btn.title = `Music: ${v <= 0 ? 'off' : v < 0.4 ? 'quiet' : 'on'} (tap to change)`; };
  show(getVolume().music);
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); const v = getVolume().music, next = v >= 0.4 ? 0.25 : v > 0 ? 0 : 0.6; setVolume({ music: next }); show(next); });
}).catch(() => { $('musicBtn').hidden = true; });
// hold to tilt: the same axis Q/E give you sideways, now up and down
for (const [id, dir] of [['camUpBtn', 1], ['camDownBtn', -1]]) {
  let held = 0;
  const stop = () => { clearInterval(held); held = 0; };
  $(id).addEventListener('pointerdown', (e) => {
    e.preventDefault();
    camPitchT = clamp(camPitchT + dir * 0.14, 0.05, 1.35);
    stop();
    held = setInterval(() => { camPitchT = clamp(camPitchT + dir * 0.07, 0.05, 1.35); }, 40);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $(id).addEventListener(ev, stop);
}
$('viewBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); cycleView(); });
$('aimBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); setAutoAim(!autoAim); });
$('aimBtn').classList.toggle('on', autoAim);
const LOOK_HELP = { classic: $('lookHelp').innerHTML, laptop: '<b>WASD</b> move &middot; <b>Mouse</b> look &middot; <b>Esc</b> frees the mouse &middot;' };
function setControls(on, say) {
  laptop = on;
  try { localStorage.setItem('realm_ctrl', on ? 'laptop' : 'classic'); } catch (e) {}
  $('ctrlBtn').firstChild.textContent = on ? 'Laptop' : 'Classic';
  $('lookHelp').innerHTML = LOOK_HELP[on ? 'laptop' : 'classic'];
  if (!on && !mouseLook()) exitLock();
  if (on && say) grabMouse();
  if (say) toast(on ? 'Laptop controls: WASD walk, the mouse looks, Esc frees it (the Laptop button switches back)' : 'Classic controls: drag to look');
}
setControls(laptop, false);
$('ctrlBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); setControls(!laptop, true); });
$('bagBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); toggleBag(); });
// Fold open (a near-square touch screen): pull the camera back a little to show more world
let squareBoost = 0;
const fitSquare = () => {
  const a = innerWidth / innerHeight, want = matchMedia('(pointer: coarse)').matches && a > 0.8 && a < 1.25 ? 3 : 0;
  camDistT = clamp(camDistT + want - squareBoost, 3, 18); squareBoost = want;
};
fitSquare();
addEventListener('resize', () => {
  fitSquare();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

await LOAD.step('Almost there', 95);
/* ---------- main loop ---------- */
// THREE.Clock is deprecated since r183: the same two reads, off performance.now()
const clock = { elapsedTime: 0, last: performance.now(), getDelta() { const n = performance.now(), d = (n - this.last) / 1000; this.last = n; this.elapsedTime += d; return d; } };
const camPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
let first = true;

function update(dt, now) {
  const t = clock.elapsedTime;
  U.time.value = t;
  LANDSYS?.update?.(dt, now);

  // movement relative to the camera: keys (WASD and the arrows both walk), the touch stick, a gamepad
  const k = (c) => (keys[c] ? 1 : 0);
  const still = fainted || modal;
  let fy = still ? 0 : clamp(k('KeyW') - k('KeyS') + k('ArrowUp') - k('ArrowDown'), -1, 1);
  let fx = still ? 0 : clamp(k('KeyD') - k('KeyA') + k('ArrowRight') - k('ArrowLeft'), -1, 1);
  if (joy && !fainted) { fx += joy.fx; fy += joy.fy; }
  pollPad(dt, now);
  if (pad.on && !still) { fx += pad.fx; fy += pad.fy; }
  if (!building) camPitchT = clamp(camPitchT + (k('KeyZ') - k('KeyX')) * 1.7 * dt, 0.05, 1.35); // tilt up / down
  const moving = Math.hypot(fx, fy) > 0.15;
  const running = moving && (sprintOn || ((keys.ShiftLeft || keys.ShiftRight) && !shiftCancel) || pad.run || (joy && Math.hypot(joy.fx, joy.fy) > 0.98));
  const nitroNow = nitroOn(now);
  // the nitro gauge: draining while it burns, refilling while it recharges
  nitro = nitroNow ? (move.nitroUntil - now) / (windrunner() ? 4500 : 3000) : clamp(1 - (move.nitroReady - now) / (windrunner() ? 2500 : 5000), 0, 1);
  nitroLock = !nitroNow && now < move.nitroReady;
  if (now - staminaAt > 500) stamina = Math.min(STAMINA_MAX, stamina + dt * 32 * (1 + tal('staminaRegenPct') / 100));
  pose.v = CM.postureTick(pose.v, (now - pose.at) / 1000, dt, 18); // your posture settles once the blows stop
  if (tal('lowHpRegen') && !fainted && hp > 0 && hp < stats.hp * 0.25) { regen += dt * stats.hp * 0.01; if (regen >= 1) { hp += Math.floor(regen); regen -= Math.floor(regen); updateHud(); } } // Second Wind
  updateCombatFx(dt, now);
  if (combo.queued && attackCd <= 0) { if (now - combo.queued < 260) swing('R'); combo.queued = 0; } // the early press, now it can land
  updateLock(dt);
  updateWard(t);
  const camping = inSafe(P.x, P.z);
  mana = Math.min(MANA_MAX, mana + dt * (MANA_MAX / 8) * (camping ? 2 : 1) * (1 + tal('manaRegenPct') / 100)); drawMana();
  if (camping && !fainted && hp < stats.hp) { // resting by the fire: about 6% of your health a second
    regen += dt * stats.hp * 0.06;
    if (regen >= 1) { hp = Math.min(stats.hp, hp + Math.floor(regen)); regen -= Math.floor(regen); updateHud(); }
  }
  // Smoothing is frame-rate independent: damp(k, dt) is the fraction of the way to close
  // this frame for a time constant 1/k, where a bare `dt * k` would snap at low frame rates
  // and crawl at high ones. That difference is most of what reads as jerk.
  {
    const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    let mx = -sy * fy + cy * fx, mz = -cy * fy - sy * fx;
    const len = Math.hypot(mx, mz) || 1;
    dir.x = moving ? mx / len : 0; dir.z = moving ? mz / len : 0;
    const top = move.flying ? (nitroNow ? SPEED.flyNitro : running ? SPEED.flyRun : SPEED.fly) : (nitroNow ? SPEED.nitro : running ? SPEED.run : SPEED.walk);
    const speed = moving ? top * Math.min(1, len) * legSpeed() * (charging(now) ? 0.45 : stunned() ? 0.5 : 1) : 0; // charging a swing, or guard-broken: slow feet
    const wantX = moving ? (mx / len) * speed : 0, wantZ = moving ? (mz / len) * speed : 0;
    // ease into a run and coast out of it, rather than snapping between 0 and full speed
    const k = moving ? 22 : 14;
    P.vx = damp(P.vx, wantX, k, dt);
    P.vz = damp(P.vz, wantZ, k, dt);
    if (roll.t > 0) { roll.t -= dt; P.vx = roll.x; P.vz = roll.z; } // a dodge roll carries you, whatever the stick says
    const sp = Math.hypot(P.vx, P.vz);
    // above the rooftops the tile grid no longer blocks you, only the edge of the map
    const can = (x, z) => (P.y > ROOF ? x > 0.3 && z > 0.3 && x < MAP_W - 0.3 && z < MAP_H - 0.3 : free(x, z));
    if (sp > 0.02) {
      // brushing a wall only stops that axis for the frame; zeroing the speed would make
      // you re-accelerate from nothing every time you scrape a doorframe
      if (can(P.x + P.vx * dt, P.z)) P.x += P.vx * dt;
      if (can(P.x, P.z + P.vz * dt)) P.z += P.vz * dt;
      P.phase += dt * sp * 2.4;
    } else { P.vx = P.vz = 0; }
    if (moving) P.heading = damp(P.heading, P.heading + wrapAngle(Math.atan2(mx, mz) - P.heading), 14, dt);
    // The camera does not turn on its own. You move relative to it, so if it swung round after
    // your facing, "left" would rotate as you ran and holding A would carry you in a circle.
    // Drag, or Q and E, turn it; W always runs straight away from it.
  }
  if (mouseLook()) P.heading = camYaw + Math.PI; // in the crosshair views you face where you look
  if (pkb.t > 0) {
    pkb.t -= dt;
    if (free(P.x + pkb.x * dt, P.z)) P.x += pkb.x * dt;
    if (free(P.x, P.z + pkb.z * dt)) P.z += pkb.z * dt;
  }
  const prevY = P.y;
  if (move.flying) { // Space (A, ⤒) held climbs, C (B, ⬇) held comes down, else you hover
    const up = keys.Space || pad.a || touchHold.up ? 1 : 0, down = keys.KeyC || pad.b || touchHold.down ? 1 : 0;
    P.vy = damp(P.vy, (up - down) * (running || nitroNow ? 9 : 6), 8, dt);
    P.y = Math.min(FLY_CEIL, P.y + P.vy * dt);
  } else {
    P.vy -= (move.pounding ? 40 : 22) * dt;
    P.vy = Math.max(P.vy, move.floatDown ? -FLY_FALL : -FALL_MAX); // floating down is gentle, and no fall ever hurts
    P.y += P.vy * dt;
  }
  // the ground is the soil or the top of whatever block is under you (slopes are walked up)
  if (P.vy > 0 && solidAt(P.x, P.z, P.y) && !solidAt(P.x, P.z, prevY)) { P.y = prevY; P.vy = 0; } // bumped your head
  const ground = Math.max(groundAt(P.x, P.z, prevY), P.y > 0.5 && !free(P.x, P.z) ? ROOF : 0); // over a roof or a tree, its top holds you
  if (P.y <= ground) {
    P.y = ground;
    if (move.pounding) poundImpact();
    if (move.flying && P.vy < -0.5) move.flying = false; // came all the way down: walking again
    move.floatDown = false;
    if (!move.flying) { P.vy = 0; P.grounded = 0; move.jumps = 0; move.airSwings = 0; } else P.vy = Math.max(0, P.vy);
  } else P.grounded += dt;
  if (solidAt(P.x, P.z, P.y)) { P.y = groundAt(P.x, P.z, MAX_H); P.vy = 0; P.grounded = 0; } // never stuck inside a block
  U.player.value.set(P.x, P.y, P.z);

  // 3D hero: it reads its own speed from how the root moves; looks at the nearest monster or townsfolk
  if (P.atk >= 0) { P.atk += dt / 0.38; if (P.atk >= 1) P.atk = -1; }
  if (P.atkL >= 0) { P.atkL += dt / 0.38; if (P.atkL >= 1) P.atkL = -1; }
  let look = null, ld = 6;
  for (const mo of monsters) { const d = Math.hypot(mo.x - P.x, mo.z - P.z); if (!mo.dead && !mo.asleep && d < ld) { ld = d; look = mo; } }
  for (const n of npcs) { const d = Math.hypot(n.x - P.x, n.z - P.z); if (d < Math.min(ld, 4)) { ld = d; look = n; } }
  hero.root.position.set(P.x, P.y, P.z);
  hero.root.rotation.y = P.heading;
  hero.update(dt, { atk: P.atk, atkL: P.atkL, lookAt: look, air: P.y > groundAt(P.x, P.z, P.y) + 0.001, vy: P.vy });
  hero.root.visible = !firstPerson && !(ARENA && fainted) && !(inv > 0 && Math.floor(inv / 0.08) % 2);
  if (smokedNow() && (smokePuff -= dt) <= 0) { smokePuff = 0.12; burst(P.x, 0.4 + Math.random() * 1.2, P.z, '#9a9aa8', 3); }
  attackCd -= dt;
  attackCdL -= dt;
  inv -= dt;
  // nitro is a dash-strike: everything you run into while it burns takes a hit, once each
  if (nitroNow && !fainted) for (const m of monsters) {
    if (m.dead || move.dashHit.has(m) || Math.abs(P.y - (m.cfg.fly ? 1.1 : 0)) > 1.6 || Math.hypot(m.x - P.x, m.z - P.z) > reachOf(m, 0.8, 1.2)) continue;
    move.dashHit.add(m);
    hitMonster(m, statNow('atk') * 1.25, { kb: 2.2, stagger: 450, quiet: true });
    sfx('dash');
  }
  updateMultiplayer(dt, now);
  updateFarm(dt, now);

  // monsters: during a perfect dodge's slow time they (and their shots) move at a crawl, you don't
  const wdt = dt * worldScale(now);
  LANDFOE?.update(wdt, now);
  for (const mo of monsters) {
    const v = mo.view;
    v.anim?.(wdt, mo);
    if (mo.dead) {
      if (mo.dying !== undefined && mo.dying < 1) {
        mo.dying += wdt / 0.22;
        v.g.scale.y = (v.sy || 1) * Math.max(0.01, 1 - mo.dying);
        if (mo.dying >= 1) { scene.remove(v.g); mo.dying = 2; }
      }
      continue;
    }
    const dx = P.x - mo.x, dz = P.z - mo.z, dist = Math.hypot(dx, dz) || 1;
    const ox = mo.x, oz = mo.z;
    let vx, vz;
    if (mo.kb > 0) { // knocked flying: friction bleeds the speed; a wall or another foe on the way is a splat
      const sp = Math.hypot(mo.kvx, mo.kvz), nx = mo.x + mo.kvx * wdt, nz = mo.z + mo.kvz * wdt;
      vx = mo.kvx; vz = mo.kvz;
      if (!monsterFree(mo, nx, nz)) { if (sp >= CM.SPLAT_MIN) splatFoe(mo, sp); mo.kb = 0; vx = vz = 0; }
      else for (const o of monsters) {
        if (o === mo || o.dead || o === mo.bumped || o.asleep) continue;
        if (Math.hypot(o.x - nx, o.z - nz) > (mo.cfg.big ? 0.8 : 0.5) + (o.cfg.big ? 0.8 : 0.5)) continue;
        mo.bumped = o;
        if (sp >= CM.SPLAT_MIN) { // two bodies meet: both take it, and the one struck flies on with its share
          const [keep, give] = CM.transfer(sp, massOf(mo), massOf(o));
          splatFoe(mo, sp); splatFoe(o, sp);
          shove(o, mo.kvx / sp, mo.kvz / sp, give * massOf(o), mo.kbPow); o.bumped = mo;
          mo.kvx *= keep / sp; mo.kvz *= keep / sp; vx = mo.kvx; vz = mo.kvz;
        }
        break;
      }
      const k = Math.exp(-CM.KB_FRICTION * wdt);
      mo.kvx *= k; mo.kvz *= k;
      if (sp * k < 0.5) mo.kb = 0;
    }
    else if (mo.stagger > now || (mo.y || 0) > 0.05) { vx = 0; vz = 0; } // reeling from a hit, or up in the air
    else if (mo.cfg.land && LANDFOE) [vx, vz] = LANDFOE.think(mo, wdt, now, dx, dz, dist); // the Sendlands' AI
    else if (mo.slamAt !== undefined || mo.lungeAt !== undefined) { vx = 0; vz = 0; } // winding up: rooted
    else if (mo.dash > 0) { mo.dash -= wdt; vx = mo.dashX; vz = mo.dashZ; }
    else if (!fainted && !smokedNow() && !inSafe(P.x, P.z) && dist < mo.cfg.aggro) { vx = dx / dist * mo.cfg.speed; vz = dz / dist * mo.cfg.speed; }
    else {
      mo.t -= wdt;
      if (mo.t <= 0) {
        const a = Math.random() * Math.PI * 2, idle = Math.random() < 0.4;
        mo.vx = idle ? 0 : Math.cos(a) * mo.cfg.speed * 0.5;
        mo.vz = idle ? 0 : Math.sin(a) * mo.cfg.speed * 0.5;
        mo.t = 0.7 + Math.random() * 1.6;
      }
      vx = mo.vx; vz = mo.vz;
    }
    if (mo.dead) continue; // a splat can finish it
    if (mo.chill > performance.now()) { vx *= mo.chillMul; vz *= mo.chillMul; }
    if (monsterFree(mo, mo.x + vx * wdt, mo.z)) mo.x += vx * wdt; else mo.t = 0;
    if (monsterFree(mo, mo.x, mo.z + vz * wdt)) mo.z += vz * wdt; else mo.t = 0;
    mo.velX = wdt > 0 ? (mo.x - ox) / wdt : 0; mo.velZ = wdt > 0 ? (mo.z - oz) / wdt : 0; // for shots that lead it
    if (Math.hypot(vx, vz) > 0.05 && mo.kb <= 0) mo.face += wrapAngle(Math.atan2(vx, vz) - mo.face) * Math.min(1, wdt * 8);
    if ((mo.y || 0) > 0 || mo.vy > 0) { mo.vy -= 22 * wdt; mo.y = Math.max(0, (mo.y || 0) + mo.vy * wdt); if (!mo.y) mo.vy = 0; } // launched, then down
    mo.posture = CM.postureTick(mo.posture || 0, (now - (mo.postAt || 0)) / 1000, wdt, mo.cfg.boss ? 10 : 16);
    const tt = t * 1 + mo.seed;
    v.g.position.set(mo.x, mo.y || 0, mo.z);
    v.g.rotation.y = mo.face;
    if (mo.type === 'slime' || mo.type === 'king') { const s = Math.sin(tt * 6); v.body.scale.set(1 - s * 0.08, 1 + s * 0.12, 1 - s * 0.08); }
    else if (mo.type === 'shroom') v.body.rotation.z = Math.sin(tt * 5) * 0.12;
    else if (mo.type === 'bat') { v.body.position.y = 1.1 + Math.sin(tt * 3) * 0.15; v.wings.forEach((w, i) => { w.rotation.z = (i ? -1 : 1) * Math.sin(tt * 18) * 0.7; }); }
    else if (v.human) { // a person: the hero rig animates itself off how far the root moved
      v.g.position.y = mo.y || 0;
      v.hero.update(wdt, { atk: mo.atk, atkL: mo.atkL, lookAt: fainted ? null : { x: P.x, z: P.z }, air: (mo.y || 0) > 0.05, vy: mo.vy || 0 });
      if (mo.atk >= 0) { mo.atk += wdt / 0.38; if (mo.atk >= 1) mo.atk = -1; }
      if (mo.atkL >= 0) { mo.atkL += wdt / 0.38; if (mo.atkL >= 1) mo.atkL = -1; }
      mo.cd = (mo.cd || 0) - wdt;
      if (!mo.cfg.land) { // the gladiator: his staff from range, his sword up close (the Shadow Self has its own mind)
        const [near, far] = mo.cfg.cast;
        if (!fainted && !smokedNow() && mo.cd <= 0 && dist > near && dist < far) { // staff: open fire from range
          mo.cd = 3.4 + Math.random() * 1.8;
          mo.atkL = 0;
          setTimeout(() => { if (!mo.dead && !fainted) castFoeBall(mo); }, 140);
        } else if (!fainted && mo.cd <= 0 && dist <= near) { // sword: a swing you can see coming
          mo.cd = 1.1 + Math.random() * 0.5;
          mo.atk = 0;
        }
      }
    }
    else if (mo.type === 'golem_crystal') golemMoves(mo, v, wdt, dist, tt);
    else if (mo.type === 'spider_queen') queenMoves(mo, v, wdt, dx, dz, dist, tt);
    else if (mo.cfg.land && mo.cfg.fly) v.body.position.y = 1.1 + Math.sin(tt * 3) * 0.15;
    else if (!mo.asleep) { v.body.position.y = Math.abs(Math.sin(tt * 7)) * 0.05; v.club.rotation.x = Math.sin(tt * 4) * 0.3; }
    // white on a hit; a tell's glow (the Sendlands' foes); gold while broken open
    if (mo.flash > 0) { mo.flash -= wdt; v.mats.forEach((mt) => mt.emissive.set('#ffffff')); }
    else if (mo.glow || mo.brokenUntil > now) { const k = mo.glow ? mo.glowK ?? 1 : 0.35 + 0.25 * Math.sin(now / 90); v.mats.forEach((mt) => mt.emissive.set(mo.glow || '#ffe14a').multiplyScalar(k)); }
    else v.mats.forEach((mt, i) => mt.emissive.copy(v.base[i]));
    // a touch hurts (the Sendlands' foes hurt only with their attacks)
    if (!mo.cfg.land && !fainted && inv <= 0 && !(mo.stagger > now) && P.y < (mo.cfg.fly ? 1.6 : 0.45) && dist < (mo.cfg.giant ? mo.cfg.size * 0.75 : mo.cfg.big ? 1.0 : 0.7)) hurtPlayer(mo, dx, dz, dist);

    // name tag (only nearby; a sleeping mimic has none)
    const pos = dist < (mo.cfg.boss ? 22 : 13) && !mo.asleep ? toScreen(mo.x, (mo.cfg.tag || (mo.cfg.big ? 2.4 : mo.cfg.fly ? 1.7 : mo.type === 'goblin' ? 1.55 : 1.05)) + (mo.y || 0), mo.z) : null;
    mo.el.hidden = !pos;
    if (pos) {
      const top = mo.mhp || mo.cfg.hp;
      mo.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
      mo.bar.parentNode.hidden = mo.hp >= top;
      mo.bar.style.width = `${Math.max(0, mo.hp / top) * 100}%`;
    }
  }

  // drops
  for (const d of drops) {
    if (d.taken) {
      d.taken += dt / 0.22;
      d.mesh.position.lerp(V.set(P.x, 0.8, P.z), Math.min(1, dt * 14));
      d.mesh.scale.setScalar(Math.max(0.01, 1 - d.taken));
      if (d.taken >= 1) { scene.remove(d.mesh); d.gone = true; }
      continue;
    }
    if (!d.ready) {
      d.vy -= 14 * dt; d.y += d.vy * dt; d.x += d.vx * dt; d.z += d.vz * dt;
      if (d.y <= 0.35) { d.y = 0.35; d.vy *= -0.45; d.vx *= 0.5; d.vz *= 0.5; if (Math.abs(d.vy) < 0.8) d.ready = true; }
    }
    d.mesh.position.set(d.x, d.ready ? 0.4 + Math.sin(t * 3 + d.born) * 0.08 : d.y, d.z);
    d.mesh.rotation[d.kind === 'coins' ? 'z' : 'y'] = t * 3;
    if (now - d.born > 60000) { scene.remove(d.mesh); d.gone = true; }
    else if (d.ready && !fainted && Math.hypot(P.x - d.x, P.z - d.z) < 0.85) collect(d);
  }
  for (let i = drops.length - 1; i >= 0; i--) if (drops[i].gone) drops.splice(i, 1);

  // effects
  updateSwings(dt);
  updateFireballs(dt, t);
  updateTomatoes(dt);
  updateFoeBalls(wdt);
  LANDDEATH?.update(dt, now);
  updateHazards(dt);
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.age += dt;
    s.v[1] -= 9 * dt;
    s.mesh.position.x += s.v[0] * dt; s.mesh.position.y += s.v[1] * dt; s.mesh.position.z += s.v[2] * dt;
    s.mesh.material.opacity = Math.max(0, 1 - s.age / s.life);
    if (s.age >= s.life) { scene.remove(s.mesh); s.mesh.material.dispose(); sparks.splice(i, 1); }
  }

  // camera: chase from behind and above, looking a little ahead
  fov += ((nitroNow ? 74 : running && moving ? 64 : 58) - fov) * Math.min(1, dt * 6); // the view widens with speed
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camDist = damp(camDist, camDistT, 5, dt);
  camPitch = damp(camPitch, camPitchT, 5, dt);
  clouds.rotation.y += dt * 0.006;
  if (UNDER) lantern.position.set(P.x, 1.8 + P.y, P.z);
  flicker.forEach((l, i) => { l.intensity = (l.userData.base || 8) + Math.sin(t * 13 + i * 2) * 0.8 + Math.sin(t * 7.1 + i) * 0.9; });
  for (const b of boats) {
    if (b.sail) {
      const a = t * b.sail.speed + b.ph;
      b.g.position.x = b.x + Math.sin(a) * b.sail.amp;
      b.g.rotation.y = damp(b.g.rotation.y, Math.cos(a) > 0 ? Math.PI / 2 : -Math.PI / 2, 1.2, dt);
    }
    b.g.position.y = b.y + Math.sin(t * 1.3 + b.ph) * 0.05;
    b.g.rotation.z = Math.sin(t * 0.9 + b.ph) * 0.04;
    b.g.rotation.x = Math.sin(t * 0.7 + b.ph * 2) * 0.02;
  }
  for (const f of fishJumps) {
    f.t += dt;
    if (f.t < 0) continue;
    if (!f.from) {
      const c = waterSpot();
      if (!c) { f.t = -3; continue; }
      const a = Math.random() * Math.PI * 2;
      f.from = c; f.dir = a; f.g.visible = true;
      splash(c[0], c[1]);
    }
    const k = f.t / 0.9, x = f.from[0] + Math.sin(f.dir) * 1.3 * k, z = f.from[1] + Math.cos(f.dir) * 1.3 * k;
    f.g.position.set(x, Math.sin(Math.PI * k) * 0.95 - 0.05, z);
    f.g.rotation.set(-Math.cos(Math.PI * k) * 1.1, f.dir, 0);
    if (k >= 1) { splash(x, z); f.g.visible = false; f.from = null; f.t = -1.5 - Math.random() * 3; }
  }
  for (const sc of schools) sc.fish.forEach((m, i) => {
    const a = t * sc.speed + (i / sc.fish.length) * Math.PI * 2 * 0.35, r = sc.r + Math.sin(t * 0.8 + i) * 0.25;
    m.position.set(sc.cx + Math.cos(a) * r, 0.02, sc.cz + Math.sin(a) * r);
    m.rotation.y = -a + (sc.speed > 0 ? 0 : Math.PI) + Math.sin(t * 6 + i) * 0.15;
  });
  for (let i = splashes.length - 1; i >= 0; i--) {
    const sp = splashes[i];
    sp.age += dt / 0.6;
    sp.m.scale.setScalar(0.15 + sp.age * 0.7);
    sp.m.material.opacity = 1 - sp.age;
    if (sp.age >= 1) { scene.remove(sp.m); sp.m.material.dispose(); splashes.splice(i, 1); }
  }
  if (shoulder) {
    // Behind you and off your right shoulder, pointing where you aim. The pivot sits beside your
    // head, so the crosshair line runs past you rather than through you; the camera comes in
    // short of any wall between the pivot and where it wants to be.
    const cp = Math.cos(fpPitch), sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    SH_F.set(-sy * cp, Math.sin(fpPitch), -cy * cp);   // where you're looking
    SH_R.set(cy, 0, -sy);                               // your right
    SH_P.set(P.x, P.y + 1.55, P.z).addScaledVector(SH_R, 0.62);
    SH_W.copy(SH_P).addScaledVector(SH_F, -3.1);
    SH_W.y += 0.2;
    CAM_DIR.copy(SH_W).sub(SH_P);
    const reach = CAM_DIR.length();
    CAM_RAY.set(SH_P, CAM_DIR.divideScalar(reach));
    CAM_RAY.far = reach;
    const hit = CAM_RAY.intersectObjects(worldMeshes, false)[0];
    if (hit) SH_W.copy(SH_P).addScaledVector(CAM_RAY.ray.direction, Math.max(0.6, hit.distance - 0.25));
    camera.position.copy(SH_W);
    lookAt.copy(SH_P).addScaledVector(SH_F, 12);
    camera.lookAt(lookAt);
    first = true; // third person snaps straight back to its spot when you switch
  } else if (firstPerson) {
    const cp = Math.cos(fpPitch);
    camera.position.set(P.x, P.y + 1.35, P.z);
    lookAt.set(P.x - Math.sin(camYaw) * cp, P.y + 1.35 + Math.sin(fpPitch), P.z - Math.cos(camYaw) * cp);
    camera.lookAt(lookAt);
    first = true; // third person snaps straight back to its spot when you switch
  } else {
    camGround = damp(camGround, groundAt(P.x, P.z, P.y), 6, dt); // eased, so stepping onto a block doesn't jolt the view
    const cp = Math.cos(camPitch), target = V.set(P.x, 0.9 + camGround + (P.y - camGround) * 0.5, P.z);
    const want = new THREE.Vector3(P.x + Math.sin(camYaw) * camDist * cp, target.y + Math.sin(camPitch) * camDist + 0.6, P.z + Math.cos(camYaw) * camDist * cp);
    // Don't sit behind the scenery. Cast from the player's head out to where the camera
    // wants to be, and if a wall is in the way, come in short of it. Without this the
    // stands swallow the view whenever you sit with a tier behind you.
    // Line of sight. Try the shot we want; if scenery is in the way, climb — a higher angle
    // clears a tier or a wall without giving up the distance — and only hug in if even the
    // steepest angle is blocked. Hugging was leaving the camera in your back on the top row.
    const clearAt = (pitch) => {
      const c = Math.cos(pitch);
      CAM_DIR.set(P.x + Math.sin(camYaw) * camDist * c, target.y + Math.sin(pitch) * camDist + 0.6, P.z + Math.cos(camYaw) * camDist * c).sub(target);
      const reach = CAM_DIR.length();
      if (reach < 0.4) return { ok: true, reach };
      CAM_RAY.set(target, CAM_DIR.clone().divideScalar(reach));
      CAM_RAY.far = reach;
      const hit = CAM_RAY.intersectObjects(worldMeshes, false)[0];
      return { ok: !hit || hit.distance >= reach - 0.2, reach, hit: hit && hit.distance, dir: CAM_RAY.ray.direction.clone() };
    };
    let shot = clearAt(camPitch);
    for (const extra of [0.22, 0.44, 0.66, 0.9]) {
      if (shot.ok) break;
      const p = Math.min(1.45, camPitch + extra);
      const t = clearAt(p);
      if (t.ok) { shot = t; want.set(P.x + Math.sin(camYaw) * camDist * Math.cos(p), target.y + Math.sin(p) * camDist + 0.6, P.z + Math.cos(camYaw) * camDist * Math.cos(p)); }
      else shot = t;
    }
    if (!shot.ok && shot.dir) want.copy(shot.dir).multiplyScalar(Math.max(1.9, shot.hit - 0.4)).add(target);
    // snap in to a wall, ease back out, so a pillar you pass doesn't yank the camera
    if (first) { camPos.copy(want); first = false; }
    else camPos.lerp(want, Math.min(1, dt * (want.distanceTo(target) < camPos.distanceTo(target) ? 26 : 8)));
    camera.position.copy(camPos);
    if (shake > 0) { shake -= dt; camera.position.x += (Math.random() - 0.5) * 0.15; camera.position.y += (Math.random() - 0.5) * 0.15; }
    const ahead = 2.2 * Math.max(0, Math.cos(camPitch * 1.15)); // look a little ahead, less so from high up
    lookAt.set(target.x - Math.sin(camYaw) * ahead, target.y, target.z - Math.cos(camYaw) * ahead);
    camera.lookAt(lookAt);
  }
  if ($('crosshair').hidden === mouseLook()) $('crosshair').hidden = !mouseLook();
  { // the aim indicator: a ring where the shot stops, and for a lob the arc it travels
    const el = $('aimRing'), a = aimPoint(), raw = a && toScreen(a.x, a.y, a.z);
    // and one more pass of smoothing on screen, so a turn slides the ring across the sand
    const at = !raw ? null : aimSmooth.on ? [damp(aimSmooth.x, raw[0], 26, dt), damp(aimSmooth.y, raw[1], 26, dt)] : raw;
    if (at) { aimSmooth.on = true; aimSmooth.x = at[0]; aimSmooth.y = at[1]; } else { aimSmooth.on = false; }
    if (at) {
      el.style.left = `${at[0]}px`;
      el.style.top = `${at[1]}px`;
      el.classList.toggle('on-target', a.hit === 'player' || a.hit === 'monster');
      el.classList.toggle('lob', a.hit === 'tomato');
    }
    if (el.hidden !== !at) el.hidden = !at;
    drawAimArc(a && a.hit === 'tomato' && at ? a : null);
  }
  for (const g of gates) if (g.arch) {
    const c = camera.position;
    g.arch.visible = !(g.edge === 'n' ? c.z < g.z + 0.6 : g.edge === 's' ? c.z > g.z - 0.6 : g.edge === 'w' ? c.x < g.x + 0.6 : c.x > g.x - 0.6);
  }
  updateSky();
  ART?.update(dt, now); // after the sky: the Sendlands' weather tints what the hour set
  if (OUTDOOR) sun.position.set(P.x + sky.dir.x * 36, Math.max(sky.dir.y, 0.3) * 36, P.z + sky.dir.z * 36);
  else sun.position.set(P.x - 16, 30, P.z + 12);
  sun.target.position.set(P.x, 0, P.z);

  // labels, floating text, gates
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    f.age += dt / 0.8;
    const pos = toScreen(f.x, f.y + f.age * 0.8, f.z);
    f.el.style.opacity = Math.max(0, 1 - f.age * f.age);
    if (pos) f.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -50%) scale(${1 + Math.max(0, 0.3 - f.age)})`;
    if (f.age >= 1) { f.el.remove(); floats.splice(i, 1); }
  }
  // townsfolk turn to face you when you come near, and talk when you are close
  for (const n of npcs) {
    const d = Math.hypot(P.x - n.x, P.z - n.z);
    n.heading += wrapAngle((d < 4 ? Math.atan2(P.x - n.x, P.z - n.z) : 0) - n.heading) * Math.min(1, dt * 4);
    n.hero.root.position.set(n.x, 0, n.z);
    n.hero.root.rotation.y = n.heading;
    n.hero.update(dt, { lookAt: d < 6 ? P : null });
    if (d < 2.4 && !n.greeted) { n.greeted = true; n.hero.emote('happy', 1.2); }
    if (d > 4) n.greeted = false;
    const pos = d < 16 ? toScreen(n.x, HERO_H + 0.3, n.z) : null;
    n.el.hidden = !pos;
    if (pos) n.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
    const say = d < 2.4 ? `“${n.line}”` : n.sub;
    if (n.small.textContent !== say) n.small.textContent = say;
  }
  for (const s of signs) {
    const pos = Math.hypot(s.x - P.x, s.z - P.z) < (s.near || 26) ? toScreen(s.x, s.y, s.z) : null;
    s.el.hidden = !pos;
    if (pos) s.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
  }
  let nearest = null, nd = 9;
  gates.forEach((g) => {
    const d = Math.hypot(g.x - P.x, g.z - P.z), pos = d < 22 ? toScreen(g.x, g.y, g.z) : null;
    g.el.hidden = !pos;
    if (pos) g.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
    if (d < nd) { nd = d; nearest = g; }
  });
  action = modal || fainted ? null : currentAction();
  $('sailBtn').hidden = !action || !!action.info;
  if (action && $('sailBtn').dataset.label !== action.btn) { $('sailBtn').dataset.label = action.btn; $('sailBtn').innerHTML = `${action.btn}<kbd>E</kbd>`; }
  $('nearChip').hidden = !nearest && !action;
  if (action) $('nearText').textContent = action.text;
  else if (nearest) $('nearText').textContent = nearest.name;

  // HUD bits that change every frame
  $('nitroFill').style.width = `${nitro * 100}%`;
  $('nitroFill').style.opacity = nitroLock ? 0.4 : 1;
  const nt = nitroOn(now) ? 'GO!' : nitro >= 1 ? (sprintOn ? 'Run' : 'Ready') : `${Math.max(1, Math.ceil((move.nitroReady - now) / 1000))} s`;
  if ($('nitroText').textContent !== nt) $('nitroText').textContent = nt;
  const st = Math.round(stamina);
  if (st !== updateHud.st) { updateHud.st = st; $('stFill').style.width = `${st}%`; $('stFill').parentElement.classList.toggle('low', st < DODGE_COST); }
  drawMinimap(now);
  for (const c of ceilings) c.visible = camera.position.y < 4.6 || Math.hypot(camera.position.x - c.userData.at[0], camera.position.z - c.userData.at[1]) > 2.6;
  if (MINE || A.land) updateBossBars();

  // stitched maps: the area name follows you as you walk from one district into the next
  const region = (A.regions || []).find(({ box: [x1, z1, x2, z2] }) => P.x >= x1 && P.z >= z1 && P.x < x2 && P.z < z2);
  if (region && $('areaTitle').textContent !== region.title) {
    $('areaTitle').textContent = region.title;
    $('miniLabel').textContent = region.title.replace('Kingdom ', 'The ');
  }

  // walk off the map through an opening (or into a door) -> the neighbouring area
  const gx = Math.floor(P.x), gz = Math.floor(P.z);
  const exit = A.exits.find(({ edge, range: [a, b] }) =>
    edge === 'n' ? P.z <= 0.6 && gx >= a && gx <= b : edge === 's' ? P.z >= MAP_H - 0.3 && gx >= a && gx <= b
      : (edge === 'w' ? P.x <= 0.45 : P.x >= MAP_W - 0.45) && gz >= a && gz <= b)
    || (A.doors || []).find((d) => gx >= d.x && gx < d.x + d.w && gz >= d.y && gz < d.y + d.h);
  if (exit && P.y < 2) goTo(exit.href); // flying high over a gate doesn't take you through it
}

SPAWN_LIST.forEach((type) => spawnMonster(type));
/* The Sendlands' systems (realm/citadel/SPEC.md "The client hook"): everything they may touch of this page goes
   through ctx. Builders add members in their own block below, never inline in another's. */
if (A.land) {
  const ctx = {
    THREE, scene, camera, renderer, A, AREA, MAP_W, MAP_H, SIGNED, ME, REALM, P, monsters, MONSTERS, LOOT, mp,
    hero: () => hero, stats: () => stats, hp: () => hp, setHp: (n) => { hp = Math.max(0, Math.min(stats.hp, n)); updateHud(); },
    mana: () => mana, setMana: (n) => { mana = Math.max(0, Math.min(MANA_MAX, n)); drawMana(); }, stamina: () => stamina,
    fainted: () => fainted, modalOpen: () => !!modal, keys, toScreen, groundAt, free, inSafe,
    spawnMonster, killMonster, hitMonster, floatText, toast, chatLine, burst, sfx, updateHud, faint,
    tp: (x, z) => { P.x = x; P.z = z; P.vx = P.vz = 0; },
  };
  // ctx: land and art (builder C): art.setBeacon / setNode / addStructure / removeStructure / setPlot / setNoise, the land's grid
  ctx.art = (await import('../citadel/art.js')).art; ctx.land = A; ctx.landArt = ART;
  // ctx: combat (builder D): the fight's rules and talents, the foes (../citadel/monsters.js), falls and graves
  // (../citadel/death.js), and the engine's combat moves the AI drives. Builder E sets noise, bossDown and talents.
  {
    const cat = await (await fetch('/meta/citadel-catalogue.json')).json();
    Object.assign(RULES, cat.rules.combat);
    const [{ catalogueMonsters, startFoes }, { startDeath }, { NET }] = await Promise.all([import('../citadel/monsters.js'), import('../citadel/death.js'), import('../citadel/combat-net.js')]);
    Object.assign(MONSTERS, catalogueMonsters(cat));
    const BASE_STATS = { ...stats };
    let lastRes = null;
    ctx.PHONE = PHONE;
    ctx.combat = {
      CM, rules: RULES, talents: TAL, history, historySeq: () => historySeq, net: NET, catalogue: cat,
      noise: () => 0, bossDown: () => false, // the world state's (builder E): a region's Noise, and a boss the server has down
      // a foe's blow (or shot) on you: the same door as every monster hit, so parry, dodge, guard and posture all apply
      strike(m, o = {}) {
        if (fainted || (inv > 0 && lastRes !== 'parry' && lastRes !== 'block')) return 'inv';
        const dx = P.x - (o.x ?? m.x), dz = P.z - (o.z ?? m.z), d = Math.hypot(dx, dz) || 1;
        return (lastRes = hurtPlayer(m, dx, dz, d, o));
      },
      shove, splat: splatFoe, hitMonster, drop: dropMonster, monsterFree, smoked: smokedNow, parrying, shootAt, postureMax: postureMaxOf,
      roll: () => ({ active: dodging(), at: roll.at, until: roll.until }),
      playerVel: () => ({ x: P.vx, z: P.vz }),
      shake: (v) => { shake = Math.max(shake, v); },
      shovePlayer: (ux, uz, sp) => { pkb = { x: ux * sp, z: uz * sp, t: 0.2 }; },
      reportKill(m) {
        if (!SIGNED || !ME.online) { if (!guestLootHint) { guestLootHint = true; chatLine('', "Combat XP and loot are for signed-in heroes: sign in at Sendy Universe to earn them.", true); } return; }
        const x = m.x, z = m.z;
        NET.kill(m.type, x, z, m.dmgLog).then((r) => {
          let y = 1.9;
          for (const [k, n] of Object.entries(r.xp || {})) if (n > 0) { floatText(x, y, z, `+${n} ${k[0].toUpperCase()}${k.slice(1)} XP`, '#ffe066'); y += 0.4; }
          for (const [k, n] of Object.entries(r.items || {})) if (n > 0) { floatText(x, y, z, `+${n} ${k.replace(/_/g, ' ')}`, '#c8ff2e'); y += 0.4; }
          dispatchEvent(new CustomEvent('citadel:act', { detail: { act: 'kill', monster: m.type, result: r } }));
        }, (e) => { if (e.status !== 429) chatLine('', `That kill was not counted: ${e.message}`, true); });
      },
      downed(on) { fainted = on; if (on) { exitLock(); lockOn = null; swings.length = 0; hold.on = false; } },
      revive(x, z) { P.x = x; P.z = z; P.vx = P.vz = 0; P.y = groundAt(x, z, 0); hp = stats.hp; inv = 2; fainted = false; pose.v = 0; updateHud(); },
      /** The realm's stats before the Sendlands add to them, and a way to set the sum (CM.heroStats). */
      baseStats: () => ({ ...BASE_STATS }),
      setStats(s) { for (const k of ['hp', 'atk', 'def', 'mag']) if (Number.isFinite(s[k])) stats[k] = s[k]; hp = Math.min(hp, stats.hp); updateHud(); },
      state: () => ({ posture: pose.v, stunned: stunned(), slowmo: performance.now() < slow.until, riposte: riposte.m && performance.now() < riposte.until, charging: charging() }),
    };
    LANDFOE = startFoes(ctx, cat);
    LANDDEATH = startDeath(ctx, cat);
    Object.assign(ctx.combat, { foes: LANDFOE, death: LANDDEATH, graves: LANDDEATH.graves });
    LANDCOMBAT = ctx.combat;
  }
  // ctx: systems (builder E)
  Object.assign(ctx, {
    PHONE, chatOpen: () => chatOpen,
    // a land panel or mini-game holds the hero still as a shop does; main.js's own Escape or the gamepad's B clears it
    setModal: (on) => { if (on) { if (!modal) { exitLock(); toggleBag(false); modal = { kind: 'citadel' }; } } else if (modal && modal.kind === 'citadel') modal = null; },
  });
  LANDSYS = await (await import('../citadel/index.js')).start(ctx);
}
// debug hook for tests and screenshots: __world3d.tp(x, z) teleports, .P is the player state
window.__world3d = { P, ghosts, arena, ladders: LADDERS,
  // run the game a few frames without drawing (a hidden test page gets no animation frames)
  step: (frames = 1, dt = 1 / 60) => { for (let i = 0; i < frames; i++) { clock.elapsedTime += dt; update(dt, performance.now()); } },
  combat: () => ({ flying: move.flying, nitro: nitroOn(), stamina: Math.round(stamina), lock: lockOn && (lockOn.type || lockOn.id), combo: combo.n, rolling: roll.t > 0, jumps: move.jumps, pounding: move.pounding,
    dodging: dodging(), posture: Math.round(pose.v), stunned: stunned(), guardBreaks: pose.breaks, slowmo: performance.now() < slow.until, slowCount: slow.count, worldScale: worldScale(),
    riposte: !!riposte.m && performance.now() < riposte.until, swings: swings.length, charging: charging(), parryMs: parryMs(), hp, fainted }),
  // the fight's moves and parts, for tests: press and release a held swing, guard, roll, and the Sendlands' foes and falls
  fight: { swingDown, swingUp, swing, guardUp, dodge, chargeAttack, hitMonster, shove, splat: splatFoe, rules: RULES, talents: TAL, history },
  foes: () => LANDFOE && LANDFOE.list(), landFoes: () => LANDFOE, death: () => LANDDEATH, landCombat: () => LANDCOMBAT, monster: (i) => monsters[i], action: () => action && action.text, runAction: () => action && action.run(),
  // can you walk (4-way, over the collision grid) from one tile to another?
  walkable: (x0, y0, x1, y1) => { const seen = new Set([`${x0},${y0}`]), q = [[x0, y0]]; while (q.length) { const [x, y] = q.pop(); if (x === x1 && y === y1) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy, k = `${nx},${ny}`; if (!seen.has(k) && blocked[ny] && blocked[ny][nx] === false) { seen.add(k); q.push([nx, ny]); } } } return false; },
  bossBars: () => [...document.querySelectorAll('#bosses .boss')].map((b) => b.textContent), floorBadge: () => !$('floorBadge').hidden && $('floorBadge').textContent, farms, updateIndoor, aimPoint, spectating: () => STANDS, tomatoes, throwTomato,
  arenaMod, buff: () => buffNow(), free,
  equip: (id, slot) => equip(id, slot), gearOf: (slot) => gear(slot), parrying: () => parrying(),
  view: viewName, autoAim: () => autoAim, setAutoAim: (on) => setAutoAim(on), camYaw: () => camYaw, setCamYaw: (v) => { camYaw = v; }, nitro: () => nitro, setNitro: (v) => { nitro = v; nitroLock = false; }, jump,
  spawn: (type, x, z) => { spawnMonster(type); const m = monsters[monsters.length - 1]; m.x = x; m.z = z; m.t = 99; m.vx = m.vz = 0; return monsters.length - 1; },
  foeCast: (i) => castFoeBall(monsters[i]), chilled, smoked: () => Math.max(0, (smokeUntil - performance.now()) / 1000), colosseum: () => COLO && { arena: [A.doors.find((d) => /area=arena/.test(d.href)).x + 0.5, A.doors.find((d) => /area=arena/.test(d.href)).y + 0.5], stands: [A.doors.find((d) => /area=stands/.test(d.href)).x + 0.5, A.doors.find((d) => /area=stands/.test(d.href)).y + 0.5] }, hazardNow, clockOffset: () => HAZ.offset, hazards: () => [...HAZ.views.values()], hazardClock: (ms) => { HAZ.pinned = ms === undefined || ms === null ? null : ms; }, slowed, setHp: (n) => { hp = n; updateHud(); }, drawnBlocks: (id) => ((plotViews.get(id) || {}).blockMeshes || []).reduce((n, m) => n + m.count, 0), getPitch: () => fpPitch, mana: () => mana, wardReady: () => wardReady, pillars, inSafe: () => inSafe(P.x, P.z), safe: () => SAFE && { x: SAFE.x, y: SAFE.y, r: SAFE.r }, camDistT: () => camDistT, getYaw: () => camYaw, firstPerson: () => firstPerson, setPitch: (v) => { fpPitch = v; }, openShop, hiddenBlocks, doorAngle: (id, i, j, k) => { const v = plotViews.get(id); return (v && v.doorAng && v.doorAng.get(`${i},${j},${k}`)) || 0; }, shopSpots, aimBlock, mouse, camera, building: () => building, toScreen, groundAt, solidAt, setBlocks, plots: PLOTS, placed, decorCrops, myFarm: () => myFarm, farmTile: () => farmTile(), hp: () => hp, mp, monsters, drops, field: () => field, hero: () => hero, fireballs, tp: (x, z, yaw) => { P.x = x; P.z = z; P.vx = P.vz = 0; if (yaw !== undefined) camYaw = yaw; }, cam: (dist, pitch) => { camDistT = camDist = dist; camPitchT = camPitch = pitch; }, size: [MAP_W, MAP_H], info: () => { // one full frame's draw calls and triangles (all passes, shadows included)
  renderer.info.autoReset = false; renderer.info.reset(); composer.render();
  const r = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  renderer.info.autoReset = true; return r;
} };
updateHud();
renderBag();
/* ---------- the frame rate (js/meta/perf.js, shared with Sendy's Universe) ----------
   The cap and the counter are the player's (Settings → Graphics in the Universe, kept per browser). The auto lag handler
   starts at the device's full resolution (a phone two steps under it, climbing once it holds) and steps the render
   scale, the sun's shadows, the glow pass, the grass and the far plane down the moment frames drop, back up slowly when
   there's room. */
const SHADOW0 = sun.shadow.mapSize.x, FAR0 = camera.far;
const pacer = createPacer({ auto: createAutoQuality({ start: PHONE ? 2 : 0 }), pixels: () => canvas.width * canvas.height });
const fpsBox = fpsBadge($('chat'), pacer, { inline: true, style: 'margin:4px 0 0 6px;vertical-align:top' }); // (beside "Online here")
const look = { step: -1, pr: 0, bloom: !PHONE, shadow: SHADOW0, grass: 1, dist: 1 };
function applyLook(i) {
  const L = LADDER[i];
  look.step = i;
  look.pr = pixelRatio(devicePixelRatio, L.scale);
  if (renderer.getPixelRatio() !== look.pr) {
    renderer.setPixelRatio(look.pr);
    composer.setPixelRatio(look.pr);
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
  }
  look.bloom = !PHONE && L.bloom; // (a phone never draws the glow pass: it costs more than it shows)
  const sh = Math.round(SHADOW0 * L.shadow);
  sun.castShadow = sh > 0;
  if (sh > 0 && sun.shadow.mapSize.x !== sh) { sun.shadow.mapSize.set(sh, sh); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  look.shadow = sh;
  look.grass = L.grass;
  for (const g of GRASS) g.mesh.count = Math.round(g.n * L.grass);
  look.dist = L.dist;
}
applyLook(pacer.auto.step);
addEventListener('resize', () => applyLook(look.step)); // (another screen: its own pixel ratio)
// the far plane: the step's share of the realm's, never inside the fog (the weather moves it)
function farPlane() {
  const far = Math.round(Math.max(FAR0 * look.dist, (scene.fog?.far ?? 0) + 30));
  if (far !== camera.far) { camera.far = far; camera.updateProjectionMatrix(); }
}
window.__world3d.perf = () => ({ ...look, fps: pacer.meter.fps, frames: pacer.meter.frames, cap: PERF.cap, showFps: PERF.fps, badge: !fpsBox.el.hidden && fpsBox.el.textContent, budget: pacer.auto.budget, refresh: pacer.rate.period, far: camera.far, need: pacer.auto.need, window: { ...pacer.auto.last } });
(function frame(now = performance.now()) {
  if (!pacer.begin(now)) return void requestAnimationFrame(frame); // the cap leaves this one out
  let dt = Math.min(clock.getDelta(), 0.05);
  if (hitStop > 0) { hitStop -= dt; dt *= 0.06; } // a landed hit holds the world still for a heartbeat
  update(dt, performance.now());
  sendyFrame(dt, clock.elapsedTime, camera, innerHeight / (2 * Math.tan((camera.fov * Math.PI) / 360))); // the boots' trails
  if (PORTAL) { PORTAL.ring.tick(performance.now()); PORTAL.sprout.tick(performance.now()); }
  if (SAFE) SAFE.camp.tick(performance.now());
  farPlane();
  if (!innerWidth || !innerHeight) { /* a hidden pane has no size: nothing to draw into */ }
  else if (look.bloom) composer.render(); else renderer.render(scene, camera);
  if (!frame.shown) { frame.shown = true; LOAD.done(); if (!cachedGround) setTimeout(saveGround, 1500); } // the first frame is drawn: lift the loading screen
  const moved = pacer.end();
  if (moved >= 0) applyLook(moved);
  fpsBox.update(now);
  requestAnimationFrame(frame);
})();
