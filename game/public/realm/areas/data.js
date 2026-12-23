// The Kingdom Realm's areas as data (moved out of world3d/main.js, every layout exactly as it was): the overworld's
// parts (Fields, Woods, Docks, City, Avenues), the Mine's floors, the Blacksmith, the Colosseum's pit and stands, the
// clubhouses, and stitch(), which lays the overworld's parts side by side as one map. Pure: no three.js, no DOM (node
// tests read it). Tiles: x a column, y a row (the world's z), 16 of the old 2D page's pixels each; one tile is one
// metre on the Universe's engine.
//
//   realmAreas({ plot })   every area, fresh (the Mine's 1F and the overworld adjust theirs in place as they're made);
//                          plot: whose clubhouse (its exit leads back to that plot's gate)
//   hash, distSeg, borderTrees   the helpers the layouts are drawn with
import { SHIFT_1F } from '../world3d/mine.js';

/** Pixels per tile on the old 2D page (the world queries in grid.js keep its pixel space). */
export const T = 16;

export function hash(x, y, s) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1013904223)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function distSeg(px, py, s) {
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / (dx * dx + dy * dy || 1))); // zero-length = a disc
  return Math.hypot(px - (s[0] + t * dx), py - (s[1] + t * dy));
}
export const borderTrees = (edges, W = 48, H = 36) => {
  const t = [];
  if (edges.includes('n')) for (let x = 0; x < W; x += 2) t.push([x, 0]);
  if (edges.includes('s')) for (let x = 0; x < W; x += 2) t.push([x, H - 2]);
  if (edges.includes('w')) for (let y = 2; y < H - 2; y += 2) t.push([0, y]);
  if (edges.includes('e')) for (let y = 2; y < H - 2; y += 2) t.push([W - 2, y]);
  return t;
};
/* ---------- stitched maps: neighbouring areas laid side by side in one scene, so you walk (and
   see) straight across instead of warping. Each part keeps its own layout, offset by (ox, oy) tiles;
   the edges they share ('open') lose their border trees and the exits between them. ---------- */
export function stitch(title, size, parts) {
  const S = { title, size, town: true, sky: 'day', paths: [], ponds: [], tall: [], objects: [], bushes: [], stumps: [], flowers: [], trees: [], fences: [],
    plots: [], fenceRects: [], clearings: [], planks: [], decorList: [], npcs: [], doors: [], exits: [], arrive: {}, spawn: [], regions: [], parts: [],
    treeKind: () => 'tree_round' };
  // per-tile lookups (sea, beach, ground style) go to whichever part covers the tile, in its own coords
  const local = (k) => (tx, ty) => { const p = S.partAt(tx, ty); return !!(p && p.a[k] && p.a[k](tx - p.ox, ty - p.oy)); };
  S.sea = local('sea');
  S.beach = local('beach');
  for (const { a, ox, oy, open = '' } of parts) {
    const [W, H] = a.size || [48, 36], box = [ox, oy, ox + W, oy + H];
    const pt = ([x, y, ...r]) => [x + ox, y + oy, ...r];
    const rect = ([x1, y1, x2, y2, ...r]) => [x1 + ox, y1 + oy, x2 + ox, y2 + oy, ...r];
    S.parts.push({ a, ox, oy, box });
    S.start ||= { x: a.start.x + ox, y: a.start.y + oy };
    S.planks.push(...(a.planks || []).map(rect));
    Object.entries(a.decor || {}).forEach(([key, count]) => S.decorList.push({ key, count, box }));
    if (a.sailing) Object.assign(S, { sailing: true, fish: a.fish, harbour: [ox, oy] });
    if (a.portal) S.portal = { ...a.portal, x: a.portal.x + ox, y: a.portal.y + oy };
    if (a.link) S.link = { ...a.link, x: a.link.x + ox, y: a.link.y + oy };
    S.paths.push(...a.paths.map(rect));
    S.ponds.push(...a.ponds.map((p) => ({ ...p, cx: p.cx + ox, cy: p.cy + oy })));
    for (const k of ['tall', 'plots', 'fenceRects']) S[k].push(...(a[k] || []).map(rect));
    S.objects.push(...a.objects.map(([k, x, y, ...r]) => [k, x + ox, y + oy, ...r]));
    for (const k of ['bushes', 'stumps', 'flowers', 'clearings']) S[k].push(...(a[k] || []).map(pt));
    S.trees.push(...a.trees.filter(([x, y]) => !(open.includes('n') && y <= 1 || open.includes('s') && y >= H - 3 || open.includes('w') && x <= 1 || open.includes('e') && x >= W - 3))
      .map(([x, y, k]) => [x + ox, y + oy, k || a.treeKind(x, y)]));
    S.fences.push(...(a.fences || []).map(([x1, x2, y]) => [x1 + ox, x2 + ox, y + oy]));
    S.npcs.push(...(a.npcs || []).map(([n, s, x, z, ...r]) => [n, s, x + ox, z + oy, ...r]));
    S.doors.push(...(a.doors || []).map((d) => ({ ...d, x: d.x + ox, y: d.y + oy })));
    S.exits.push(...a.exits.filter((e) => !open.includes(e.edge)).map((e) => ({ ...e, range: e.range.map((v) => v + (e.edge === 'n' || e.edge === 's' ? ox : oy)) })));
    for (const [k, p] of Object.entries(a.arrive || {})) S.arrive[k] ||= { x: p.x + ox, y: p.y + oy };
    S.spawn.push(...(a.spawn || []).map((type) => ({ type, box }))); // monsters stay in their own district
    if (a.grid) S.grid = { ...a.grid, xs: a.grid.xs.map((v) => v + ox), ys: a.grid.ys.map((v) => v + oy), box: [ox, oy, ox + W, oy + H] };
    S.regions.push({ title: a.title, box: [ox, oy, ox + W, oy + H] });
  }
  const [MW, MH] = size, owner = new Int16Array(MW * MH).fill(-1); // first part listed wins a tile
  S.parts.forEach(({ box: [x1, y1, x2, y2] }, i) => {
    for (let y = Math.max(0, y1); y < Math.min(MH, y2); y++) for (let x = Math.max(0, x1); x < Math.min(MW, x2); x++) if (owner[y * MW + x] < 0) owner[y * MW + x] = i;
  });
  S.partAt = (tx, ty) => { const x = Math.floor(tx), y = Math.floor(ty); return x >= 0 && y >= 0 && x < MW && y < MH ? S.parts[owner[y * MW + x]] : undefined; };
  S.groundAt = (tx, ty) => { const p = S.partAt(tx, ty); return !p ? 'grass' : p.a.town ? 'town' : p.a.ground || 'grass'; };
  return S;
}

export function realmAreas({ plot = null } = {}) {
  const PLOT_Q = plot;
  const AREAS = {
    fields: {
      title: 'Kingdom Fields',
      paths: [
        [38.5, 7.3, 38.5, 10.5, 1.4], [38.5, 10.5, 34, 12.2, 1.5], [34, 12.2, 28, 13.2, 1.7],
        [28, 13.2, 24.5, 16.5, 2.0], [24.5, 16.5, 24.5, 21, 2.4], [24.5, 21, 25.5, 22.5, 2.2],
        [0, 19, 6, 19.5, 2.6], [6, 19.5, 10, 23.5, 2.4], [10, 23.5, 16, 28, 2.3], [16, 28, 20, 33, 2.4], [20, 33, 21, 36, 2.4],
        [24.5, 21, 20, 25, 2.0], [20, 25, 16, 28, 2.0],
        [4, 15.5, 8, 14.6, 1.4], [8, 14.6, 13, 13.5, 1.5], [13, 13.5, 17, 11, 1.6],
        [19.5, 31, 26, 33.2, 1.0], [26, 33.2, 36, 33.2, 0.9],
      ],
      ponds: [
        { cx: 5.5, cy: 5.6, rx: 5.6, ry: 3.5 },
        { cx: 0.5, cy: 32.2, rx: 5.2, ry: 4.4 },
        { cx: 47.5, cy: 33.5, rx: 5.2, ry: 4.6, murky: true },
      ],
      tall: [[11, 15, 21, 23, 'g'], [34, 15, 44, 23, 'g'], [28, 3, 35, 9, 'g'], [24, 28, 29, 33, 'g'], [10, 30, 14, 33, 'd'], [2, 22, 6, 26, 'd']],
      objects: [['house_a', 36, 3, 5, 4], ['house_b', 2, 12, 4, 3], ['cave_entrance', 34, 31, 4, 2]],
      doors: [{ x: 35, y: 32, w: 2, h: 1, href: '/realm/world3d/?area=cave&from=fields', name: 'Monster Lair' }],
      start: { x: 24, y: 19 },
      bushes: [[10, 11], [2, 17], [44, 9], [45, 20], [7, 28], [9, 30], [8, 33], [11, 29], [6, 31], [36, 34], [39, 33], [43, 27], [14, 22], [27, 10]],
      stumps: [[22, 8, 'tall'], [31, 18, 'short'], [8, 20, 'short'], [41, 12, 'tall'], [18, 30, 'short']],
      flowers: [[15, 5], [10, 9], [1, 22], [3, 17], [7, 31], [34, 28], [37, 29], [40, 28], [45, 9], [46, 19], [30, 30], [19, 27], [15, 31], [33, 10], [27, 10], [4, 25], [12, 16]],
      trees: (() => {
        const t = borderTrees('n');
        [13, 15, 17, 19, 21, 23, 25, 44, 46].forEach((x) => t.push([x, 2]));
        [[33, 2], [44, 4], [46, 4], [46, 8], [46, 10], [12, 4], [0, 10], [0, 12], [2, 9], [0, 14], [0, 23], [0, 25], [2, 24], [9, 17], [22, 9],
         [46, 15], [46, 25], [46, 22], [32, 32], [35, 31], [38, 32], [7, 34], [9, 34], [11, 34], [13, 34], [15, 34], [8, 32], [12, 31],
         [44, 6], [46, 6], [18, 5], [16, 8], [20, 10], [32, 17], [31, 22], [33, 23], [27, 2], [29, 1], [30, 28], [20, 29]].forEach((p) => t.push(p));
        for (let x = 25; x < 48; x += 2) t.push([x, 34]);
        return t;
      })(),
      treeKind: (x, y) => (hash(x, y, 61) > 0.3 ? 'tree_pine' : 'tree_round'),
      fences: [[40, 47, 13], [26, 39, 25], [41, 47, 25]],
      exits: [{ edge: 'n', range: [22, 25], href: '/realm/world3d/?area=city&from=world', name: 'Kingdom City' }],
      arrive: { city: { x: 23.5, y: 1 }, cave: { x: 33, y: 33 } },
      spawn: ['slime', 'slime', 'slime', 'slime', 'shroom', 'shroom', 'shroom', 'bat', 'bat', 'goblin', 'goblin', 'king'],
    },

    woods: {
      title: 'Kingdom Woods',
      ground: 'forest',
      paths: [
        [48, 17.5, 41, 16.5, 1.3], [41, 16.5, 33, 18.5, 1.1], [33, 18.5, 25, 17, 1.1], [25, 17, 17, 19.5, 1.1],
        [17, 19.5, 8, 18.5, 1.1], [8, 18.5, 0, 18.5, 1.3],
        [25, 17, 27.5, 14.5, 0.8], [17, 19.5, 14.5, 13, 0.8], [33, 18.5, 36, 25, 0.8],
      ],
      ponds: [{ cx: 12.5, cy: 9.5, rx: 4.2, ry: 2.8 }, { cx: 40, cy: 28.5, rx: 4.6, ry: 3.1, murky: true }],
      tall: [[20, 4, 25, 8, 'g'], [5, 24, 11, 29, 'g'], [36, 6, 42, 11, 'g'], [26, 23, 31, 28, 'g'], [16, 28, 21, 31, 'd']],
      objects: [['house_b', 26, 11, 4, 3], ['log', 31, 13, 2, 1], ['log', 20, 21, 2, 1], ['log', 44, 21, 2, 1]],
      clearings: [[28, 13, 5], [12.5, 9.5, 6.5], [40, 28.5, 6.5], [36, 25, 3]],
      start: { x: 44, y: 17 },
      bushes: [[24, 10], [32, 10], [9, 14], [38, 21], [22, 25], [6, 21], [44, 12]],
      stumps: [[30, 15, 'short'], [24, 14, 'tall'], [33, 12, 'short'], [18, 15, 'short']],
      flowers: [[29, 16], [11, 13], [38, 24], [21, 22], [8, 22]],
      trees: (() => {
        const t = borderTrees('nsew');
        for (let y = 2; y < 33; y += 2) for (let x = 2; x < 45; x += 2) {
          if (hash(x, y, 91) < 0.85) t.push([x + (hash(x, y, 92) > 0.5 ? 1 : 0), y + (hash(x, y, 93) > 0.6 ? 1 : 0)]);
        }
        return t;
      })(),
      treeKind: (x, y) => { const r = hash(x, y, 61); return r < 0.5 ? 'tree_oak' : r < 0.96 ? 'tree_pine' : 'tree_round'; },
      decor: { fern: 70, mushrooms: 22 },
      exits: [
        { edge: 'e', range: [16, 19], href: '/realm/world3d/?area=city&from=woods', name: 'Kingdom City' },
        { edge: 'w', range: [17, 20], href: '/realm/world3d/?area=docks&from=woods', name: 'Kingdom Docks' },
      ],
      arrive: { city: { x: 46.5, y: 17.5 }, docks: { x: 1.5, y: 18.5 } },
      spawn: ['shroom', 'shroom', 'shroom', 'shroom', 'bat', 'bat', 'bat', 'goblin', 'goblin', 'goblin', 'slime'],
    },

    docks: {
      title: 'Kingdom Docks',
      beach: (x, y) => y > 6.5 + Math.sin(x * 0.4) * 0.8,
      sea: (x, y) => (x >= 13 && x < 35 ? y >= 22 : y > 22.2 + Math.sin(x * 0.33) * 0.9 + Math.sin(x * 0.9 + 1) * 0.35),
      planks: [[13, 19, 34, 22, 'quay'], [19, 22, 21, 31, 'dock'], [29, 22, 30, 28, 'dock']],
      paths: [[48, 17.5, 38, 17, 1.4], [38, 17, 27, 17.8, 1.3], [27, 17.8, 20, 17, 1.3]],
      ponds: [],
      tall: [[3, 2, 9, 5, 'g'], [30, 2, 37, 5, 'g']],
      objects: [
        ['tavern', 16, 14, 4, 2], ['house_b', 24, 14, 4, 2], ['lighthouse', 41, 18, 2, 2],
        ['pirate_ship', 31, 25, 6, 4], ['sloop', 9, 27, 3, 2], ['rowboat', 24, 27, 2, 1],
        ['palm', 4, 10, 2, 1], ['palm', 9, 15, 2, 1], ['palm', 36, 10, 2, 1], ['palm', 45, 12, 2, 1], ['palm', 2, 19, 2, 1], ['palm', 38, 21, 2, 1],
        ['barrel', 14, 16, 1, 1], ['crate', 15, 16, 1, 1], ['sack', 22, 16, 1, 1], ['barrel', 29, 16, 1, 1],
        ['barrel', 14, 20, 1, 1], ['crate', 33, 20, 1, 1], ['cannon', 26, 20, 2, 1], ['rope_coil', 23, 20, 1, 1],
        ['anchor', 11, 19, 1, 1], ['chest', 6, 13, 1, 1],
        ['bollard', 16, 21, 1, 1], ['bollard', 24, 21, 1, 1], ['bollard', 28, 21, 1, 1], ['bollard', 32, 21, 1, 1],
        ['buoy', 43, 28, 1, 1], ['buoy', 5, 32, 1, 1], ['buoy', 26, 33, 1, 1],
      ],
      start: { x: 44, y: 17 },
      bushes: [[12, 3], [26, 4], [41, 4], [18, 5]],
      stumps: [],
      flowers: [[14, 4], [22, 3], [44, 4]],
      trees: borderTrees('n'),
      treeKind: (x, y) => (hash(x, y, 61) > 0.5 ? 'tree_pine' : 'tree_oak'),
      exits: [{ edge: 'e', range: [16, 19], href: '/realm/world3d/?area=woods&from=docks', name: 'Kingdom Woods' }],
      arrive: { woods: { x: 46.5, y: 17.5 }, sea: { x: 20, y: 30 } },
      spawn: [],      // a peaceful harbour
      sailing: true,  // moored ships bob; a few boats sail the bay
      fish: true,     // fish jump and schools swim under the surface
    },

    // A compact 3D take on the city: high street + cross street around a fountain plaza.
    // No monsters; townsfolk (npcs) talk when you walk up. Objects may carry a sign name and a turn.
    city: {
      title: 'Kingdom City',
      pave: true,
      town: true,
      sky: 'day',
      paths: [
        [24.5, 0, 24.5, 36, 2.2], [0, 18, 48, 18, 1.8], [24.5, 18, 24.5, 18, 6.5],
        [7.5, 18, 7.5, 8.2, 0.9], [14, 18, 14, 8.2, 0.9], [32, 18, 32, 8.2, 0.9], [40.5, 18, 40.5, 8.2, 1.2],
        [7.5, 18, 7.5, 25, 0.9], [14.5, 18, 14.5, 25, 0.9], [32.5, 18, 32.5, 25, 0.9], [40.5, 18, 40.5, 25, 0.9],
      ],
      ponds: [],
      tall: [],
      objects: [
        ['house_a', 5, 4, 5, 4, 'The Blacksmith'], ['house_b', 12, 5, 4, 3], ['armoury', 29, 4, 6, 4, 'The Armory'], ['hall', 36, 2, 9, 6, 'Hero Hall'],
        ['shop', 5, 25, 5, 3, 'General Store', Math.PI], ['shop', 12, 25, 5, 3, 'Fruit Stall', Math.PI],
        ['tavern', 30, 25, 5, 3, 'Glowcap Tavern', Math.PI], ['house_a', 38, 25, 5, 4, null, Math.PI],
        ['fountain', 23, 17, 3, 2], ['crystal_pad', 16, 11, 3, 3],
        ['bench', 19, 15, 1, 1], ['bench', 29, 15, 1, 1], ['bench', 29, 20, 1, 1], ['bench', 19, 19, 1, 1],
        ['planter', 22, 13, 1, 1], ['planter', 26, 13, 1, 1], ['planter', 22, 22, 1, 1], ['planter', 26, 22, 1, 1],
        ['banner', 21, 12, 1, 1], ['banner', 27, 12, 1, 1],
        ...[2, 6, 10, 27, 31].flatMap((y) => [['lamp', 21, y, 1, 1], ['lamp', 27, y, 1, 1]]),
        ...[3, 17, 34, 45].flatMap((x) => [['lamp', x, 15, 1, 1], ['lamp', x, 20, 1, 1]]),
      ],
      start: { x: 24, y: 23 },
      bushes: [[4, 10], [10, 11], [44, 12], [3, 22], [20, 28], [28, 28], [45, 22], [11, 31]],
      stumps: [],
      flowers: [[20, 12], [28, 12], [20, 23], [29, 23], [3, 13], [45, 13], [9, 30], [40, 31]],
      trees: (() => {
        const t = borderTrees('nsew');
        [[2, 9], [19, 6], [44, 10], [2, 29], [18, 30], [28, 31], [34, 30], [45, 29]].forEach((p) => t.push(p));
        return t;
      })(),
      treeKind: (x, y) => (hash(x, y, 61) > 0.5 ? 'tree_pine' : 'tree_round'),
      npcs: [
        ['Ser Knight', 'the courteous knight of Hero Hall', 42.5, 10, { skin: 1, hc: 4, hs: 'short', equipment: { head: 'iron_helm', body: 'steel_armor', rhand: 'iron_sword', lhand: 'tower_shield', feet: 'iron_greaves' } },
          'Well met! The fields to the south are crawling with slimes.'],
        ['Mira', 'keeper of the Armory', 34.5, 10, { skin: 2, hc: 3, hs: 'long', equipment: { body: 'leather_vest', lhand: 'lantern', feet: 'leather_boots' } },
          'Bring me goblin ears and I will forge you something shiny.'],
        ['Old Fenn', 'tells stories by the fountain', 20.5, 21.5, { skin: 3, hc: 4, hs: 'bald', equipment: { eyes: 'round_specs', body: 'mage_robe', rhand: 'oak_staff' } },
          'They say a King Slime rules the meadow past the south gate...'],
        ['Pip', 'runs the Glowcap Tavern', 34.5, 23.5, { skin: 0, hc: 2, hs: 'short', equipment: { head: 'pirate_tricorn', body: 'rogue_tunic', rhand: 'cutlass' } },
          'Head west through the woods and you will smell the docks.'],
        ['Wren', 'sells potions and gossip', 9.5, 23, { skin: 4, hc: 5, hs: 'long', equipment: { head: 'wizard_hat', body: 'mage_robe', lhand: 'crystal_orb' } },
          'That crystal pad north of the plaza hums at night. Pretty, isn\'t it?'],
      ],
      exits: [
        { edge: 's', range: [22, 26], href: '/realm/world3d/?from=city', name: 'Kingdom Fields' },
        { edge: 'w', range: [16, 19], href: '/realm/world3d/?area=woods&from=city', name: 'Kingdom Woods' },
        { edge: 'n', range: [22, 26], href: '/realm/world3d/?area=avenues&from=city', name: 'Kingdom Avenues' },
      ],
      doors: [{ x: 7, y: 8, w: 1, h: 1, href: '/realm/world3d/?area=workshop&from=city', name: 'The Blacksmith' }],
      arrive: { world: { x: 23.5, y: 30.5 }, woods: { x: 4, y: 17.5 }, avenues: { x: 23.5, y: 4 }, workshop: { x: 7, y: 10 },
        respawn: { x: 23.5, y: 21 }, // the plaza, where arena fighters come back after a knockout
        // on the path in front of each building's door (the hub's map: a building's spot comes in here)
        armoury: { x: 32, y: 9 }, hall: { x: 40.5, y: 9 }, store: { x: 7.5, y: 24 }, stall: { x: 14.5, y: 24 }, tavern: { x: 32.5, y: 24 } },
      spawn: [],
    },

    // Inside the Workshop: a timber room with a crafting table (press F at it), shelves, a fireplace,
    // a bed and Tilda the tinker. The front wall is kept low so the camera can see in.
    workshop: {
      title: "The Blacksmith",
      indoor: true,
      paths: [], ponds: [], tall: [], bushes: [], stumps: [], flowers: [], trees: [], treeKind: () => 'tree_pine',
      objects: [
        ['craft_table', 5, 1, 3, 2, 'Crafting Table'], ['shelf', 1, 1, 2, 1], ['shelf', 9, 1, 2, 1], ['fireplace', 11, 1, 2, 1],
        ['bed', 1, 5, 2, 3], ['table', 9, 5, 2, 2], ['barrel', 12, 7, 1, 1], ['chest', 12, 5, 1, 1], ['crate', 1, 3, 1, 1],
      ],
      npcs: [['Tilda', 'the tinker', 3.6, 3.4, { skin: 1, hc: 2, hs: 'long', equipment: { eyes: 'round_specs', body: 'leather_vest', lhand: 'lantern' } },
        'Bring me monster parts and coins, and the crafting table brews potions. Gear is forged on-chain!']],
      hatch: { x: 10, y: 3 }, // a trapdoor in the floor: the Fossil Dig mini game (fossil.js)
      start: { x: 6, y: 7 },
      exits: [{ edge: 's', range: [6, 7], href: '/realm/world3d/?area=city&from=workshop', name: 'Kingdom City' }],
      arrive: { city: { x: 6, y: 7 } },
      spawn: [],
    },

    // The PvP arena behind Hero Hall: a round sand pit (radius 14 tiles) ringed by a stone wall and
    // stands, four broken columns for cover, four spawn pads and a gate on the south side back to the
    // city. Player hits only do damage in here. Built in code below (see ARENA).
    arena: {
      title: 'The Colosseum',
      size: [44, 44],
      arena: true,
      town: true,
      sky: 'day',
      paths: [], ponds: [], tall: [], objects: [], bushes: [], stumps: [], flowers: [], trees: [], treeKind: () => 'tree_pine',
      start: { x: 21, y: 38 },
      exits: [{ edge: 's', range: [18, 25], href: '/realm/world3d/?area=city&from=arena', name: 'Kingdom City' }],
      arrive: {},
      spawn: ['gladiator'],
    },

    // The spectators' half of the arena: the same pit at the same coordinates, but you walk on the
    // tiers instead of the sand and the rail keeps you there. Its own gate on the north side means
    // you are a fighter or a spectator by the door you came through, and switching is a walk round.
    stands: {
      title: 'Colosseum Stands',
      size: [44, 44],
      stands: true,
      town: true,
      sky: 'day',
      paths: [], ponds: [], tall: [], objects: [], bushes: [], stumps: [], flowers: [], trees: [], treeKind: () => 'tree_pine',
      start: { x: 22, y: 22 - 18.8 },
      exits: [{ edge: 'n', range: [18, 25], href: '/realm/world3d/?area=city&from=stands', name: 'Kingdom City' }],
      arrive: {},
      spawn: [],
    },

    // City blocks like the 2D city: asphalt roads with dashed lines and zebra crossings, brick
    // sidewalks, street lamps on every corner, and fenced plots with a gate onto the road. The
    // centre 2x2 blocks are merged into one mega plot (over the roads between them), as in 2D.
    avenues: (() => {
      const xs = [8.5, 24.5, 40.5, 56.5], ys = [9, 25, 41];
      // Player plots, each with its gate toward a road: [x1, y1, x2, y2, 'player', id, gate side].
      // Six city blocks, six plots (the diamond leases plots 1 to 6), each 10 x 10 (8 x 8 of soil),
      // every gate facing the middle avenue. Two strips along the south road stay decor; the barn
      // sits on the third. The portal stands on the crossing between the four middle plots.
      const farmPlots = [[12, 12, 21, 21, 's', 1], [44, 12, 53, 21, 's', 2], [44, 28, 53, 37, 'n', 3],
        [28, 12, 37, 21, 's', 4], [12, 28, 21, 37, 'n', 5], [28, 28, 37, 37, 'n', 6]]
        .map(([x1, y1, x2, y2, side, id]) => [x1, y1, x2, y2, 'player', id, side]);
      const plots = [...farmPlots, [28, 45, 37, 49, 'crops']];
      const inPlot = (x, y) => plots.some(([x1, y1, x2, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2);
      const lamps = xs.flatMap((x) => ys.flatMap((y) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => [Math.floor(x + sx * 2.4), Math.floor(y + sy * 2.4)])))
        .filter(([x, y]) => !inPlot(x, y)).map(([x, y]) => ['streetlamp', x, y, 1, 1]);
      return {
        title: 'Kingdom Avenues',
        size: [64, 52],
        town: true,
        sky: 'day',
        grid: { xs, ys, road: 1.6, walk: 1.5 },
        paths: [], ponds: [], tall: [],
        plots,
        fenceRects: [...farmPlots.map(([x1, y1, x2, y2, , , side]) => [x1, y1, x2, y2, side]), [28, 45, 37, 49, 'n']],
        objects: [
          ['house_b', 12, 2, 4, 3], ['shop', 17, 2, 4, 3, 'Seed Shop'], ['house_a', 28, 1, 5, 4], ['agent_house', 34, 2, 4, 3],
          ['tavern', 44, 2, 5, 3, 'Harvest Inn'], ['house_a', 50, 1, 4, 4],
          ['barn', 14, 45, 6, 4, "Bo's Barn"], ['shop', 46, 45, 5, 3, "Builder's Yard", Math.PI],
          ...lamps,
        ],
        start: { x: 24, y: 44 },
        bushes: [[3, 3], [60, 3], [3, 17], [61, 17], [3, 33], [61, 33], [3, 47], [60, 47]],
        stumps: [],
        flowers: [[4, 14], [60, 14], [4, 30], [60, 30], [4, 46], [60, 46]],
        trees: (() => {
          const t = borderTrees('nsew', 64, 52);
          [[2, 13], [2, 19], [60, 13], [60, 19], [2, 29], [2, 34], [60, 29], [60, 34], [2, 46], [60, 46]].forEach((p) => t.push(p));
          return t;
        })(),
        treeKind: (x, y) => (hash(x, y, 61) > 0.4 ? 'tree_round' : 'tree_pine'),
        npcs: [
          ['Farmer Bo', 'runs the Seed Shop', 20.6, 6.6, { skin: 2, hc: 1, hs: 'short', equipment: { body: 'ranger_tunic', feet: 'leather_boots' } },
            'Six plots, one per farmer, leased for a week. Walk up to a FOR LEASE sign and press E!'],
          ['Mason', "runs the Builder's Yard", 51.6, 43.9, { skin: 3, hc: 1, hs: 'short', equipment: { body: 'leather_vest', feet: 'leather_boots' } },
            'Stone, planks, glass, roof tiles, doors. Build a house on your plot!'],
          ['Kit', 'city courier', 42.8, 23, { skin: 0, hc: 2, hs: 'long', equipment: { head: 'ranger_hood', body: 'rogue_tunic', feet: 'swift_sandals' } },
            'Plots out here are up for lease. Somebody has to farm them!'],
        ],
        exits: [{ edge: 's', range: [22, 26], href: '/realm/world3d/?area=city&from=avenues', name: 'Kingdom City' }],
        portal: { x: 24.5, y: 24.5, href: '/world', name: "Sendy Universe" }, // the crossing between the middle plots
        // back from a clubhouse (and the hub map's Farm plots): just outside that plot's gate, beside its FOR LEASE sign
        // (realm-farm.js: 4.3 past the gate's first tile), so the lease is on E the moment you arrive
        arrive: { city: { x: 23.5, y: 44 }, seedshop: { x: 19, y: 6 }, inn: { x: 46, y: 6 }, ...Object.fromEntries(farmPlots.map(([x1, y1, x2, y2, , id, side]) => [`plot${id}`, { x: Math.floor((x1 + x2) / 2) + 1.5, y: side === 's' ? y2 + 1 : y1 - 2 }])) },
        spawn: [],
      };
    })(),

    // Inside a player's clubhouse (?area=clubhouse&plot=N): a cosy timber room like the Workshop.
    clubhouse: {
      title: 'Clubhouse',
      indoor: true,
      size: [14, 10],
      paths: [], ponds: [], tall: [], bushes: [], stumps: [], flowers: [], trees: [], treeKind: () => 'tree_pine',
      objects: [
        ['table', 6, 4, 2, 2], ['shelf', 1, 1, 2, 1], ['shelf', 4, 1, 2, 1], ['fireplace', 11, 1, 2, 1],
        ['bed', 1, 5, 2, 3], ['barrel', 12, 7, 1, 1], ['chest', 12, 5, 1, 1], ['crate', 9, 1, 1, 1],
      ],
      start: { x: 6, y: 7 },
      exits: [{ edge: 's', range: [6, 7], href: `/realm/world3d/?area=avenues&from=plot${PLOT_Q}`, name: 'Kingdom Avenues' }],
      arrive: {},
      spawn: [],
    },

    // The mine under the fields, built from the 2D page's cave map ('#' rock, '.' floor, '~' water).
    cave: {
      title: 'Monster Lair',
      map: '/realm/world/assets/cave/cave_map.json',
      paths: [], ponds: [], tall: [], bushes: [], stumps: [], flowers: [], trees: [], treeKind: () => 'tree_pine',
      objects: [
        ['crystal_blue', 7, 8, 2, 1], ['crystal_purple', 42, 6, 2, 1], ['crystal_blue', 43, 29, 2, 1],
        ['stalagmite_big', 18, 7, 1, 1], ['stalagmite_big', 27, 24, 1, 1], ['stalagmite_big', 35, 9, 1, 1],
        ['stalagmite_small', 8, 18, 1, 1], ['stalagmite_small', 36, 20, 1, 1], ['stalagmite_small', 13, 30, 1, 1],
        ['node_gold', 19, 11, 2, 1], ['node_iron', 8, 25, 2, 1], ['node_crystal', 36, 12, 2, 1], ['node_gold', 15, 29, 2, 1], ['node_iron', 40, 30, 2, 1],
        ['boulders', 26, 9, 2, 1], ['boulders', 43, 19, 2, 1], ['minecart', 12, 15, 2, 1],
        ['barrel', 28, 26, 1, 1], ['crate', 29, 26, 1, 1], ['chest', 8, 4, 1, 1],
      ],
      props: [ // walk-through decor: key, tx, ty
        ['glowshrooms', 35, 23], ['glowshrooms', 44, 25], ['glowshrooms', 9, 13], ['glowshrooms', 33, 30],
        ['bones', 17, 25], ['bones', 39, 16], ['puddle', 12, 8], ['pickaxe', 21, 12], ['beam', 22, 31],
      ],
      tracks: [[5, 15, 20, 15], [21, 15, 21, 35]],
      torches: [[14, 5], [22, 5], [39, 3], [34, 17], [43, 17]],
      lights: [[7.5, 8, 44], [43, 6, 44], [44, 29, 44], [35, 23, 34], [44, 25, 34], [9, 13, 34], [33, 30, 34], [37, 12, 34], [22.5, 35.5, 70]],
      start: { x: 22, y: 31 },
      exits: [{ edge: 's', range: [20, 24], href: '/realm/world3d/?from=cave', name: 'Kingdom Fields' }],
      arrive: { fields: { x: 22, y: 31 } },
      safe: { x: 18.5, y: 29.8, r: 2.2 }, // a camp in the entrance room: monsters can't come in
      spawn: ['bat', 'bat', 'bat', 'bat', 'bat', 'slime', 'slime', 'shroom', 'shroom', 'shroom', 'goblin', 'goblin'],
    },

    // The deeper floors of the Mine. Their maps are made in mine.js; you reach them by ladder.
    cave_b1: {
      title: 'Crystal Tunnels',
      paths: [], ponds: [], tall: [], bushes: [], stumps: [], flowers: [], trees: [], treeKind: () => 'tree_pine',
      objects: [
        ['crystal_blue', 58, 9, 2, 1], ['crystal_purple', 61, 14, 2, 1], ['crystal_blue', 42, 37, 2, 1], ['crystal_purple', 26, 29, 2, 1],
        ['crystal_blue', 17, 40, 2, 1], ['crystal_purple', 9, 31, 2, 1], ['crystal_blue', 13, 19, 2, 1], ['crystal_purple', 53, 45, 2, 1],
        ['node_crystal', 56, 13, 2, 1], ['node_crystal', 39, 25, 2, 1], ['node_gold', 21, 38, 2, 1],
        ['stalagmite_big', 46, 40, 1, 1], ['stalagmite_small', 30, 31, 1, 1], ['stalagmite_small', 11, 36, 1, 1], ['boulders', 6, 15, 2, 1],
      ],
      props: [['glowshrooms', 54, 44], ['glowshrooms', 36, 28], ['glowshrooms', 14, 33], ['bones', 24, 31], ['bones', 9, 22]],
      torches: [[63, 36], [9, 8]],
      lights: [[59, 10, 44], [42, 38, 44], [26, 30, 44], [17, 41, 44], [9, 32, 44], [13, 20, 44], [54, 45, 34], [62, 14, 34]],
      start: { x: 64, y: 40 },
      exits: [], arrive: {},
      spawn: ['goblin', 'goblin', 'goblin', 'goblin', 'goblin', 'bat', 'bat', 'bat', 'bat', 'bat', 'bat', 'shroom', 'shroom'],
      tough: 1.6, // everything down here hits harder and takes more to bring down
    },
    cave_b2: {
      title: 'The Hollow',
      paths: [], ponds: [], tall: [], bushes: [], stumps: [], flowers: [], trees: [], treeKind: () => 'tree_pine',
      objects: [
        ['crystal_blue', 10, 22, 2, 1], ['crystal_purple', 44, 14, 2, 1], ['crystal_blue', 42, 40, 2, 1], ['crystal_purple', 26, 8, 2, 1],
        ['stalagmite_big', 14, 14, 1, 1], ['stalagmite_big', 40, 24, 1, 1], ['stalagmite_small', 22, 44, 1, 1], ['boulders', 34, 46, 2, 1],
      ],
      props: [['bones', 24, 30], ['bones', 33, 22], ['bones', 20, 18], ['bones', 36, 34], ['glowshrooms', 12, 30], ['glowshrooms', 45, 30]],
      torches: [[17, 38]],
      lights: [[11, 23, 44], [45, 15, 44], [43, 41, 44], [27, 9, 44], [28, 27, 70]],
      start: { x: 18, y: 41 },
      exits: [], arrive: {},
      spawn: [{ type: 'golem_crystal', spot: [22, 22] }, { type: 'spider_queen', spot: [35, 30] }],
    },
    // (the Sendlands moved to the Universe's engine: /citadel is a land of its own, js/meta/land/)
  };
  // 1F is the old cave moved down SHIFT_1F rows inside a map half again as big (mine.js); shift
  // everything placed on it to match, then dress the new chambers to the north and east
  {
    const c = AREAS.cave, s = SHIFT_1F;
    c.objects.forEach((o) => { o[2] += s; });
    c.props.forEach((o) => { o[2] += s; });
    c.tracks.forEach((t) => { t[1] += s; t[3] += s; });
    c.torches.forEach((t) => { t[1] += s; });
    c.lights.forEach((l) => { l[1] += s; });
    c.start.y += s;
    c.arrive.fields.y += s;
    c.safe.y += s;
    c.objects.push(['crystal_blue', 20, 6, 2, 1], ['crystal_purple', 55, 9, 2, 1], ['node_gold', 26, 10, 2, 1], ['node_iron', 49, 7, 2, 1],
      ['stalagmite_big', 17, 9, 1, 1], ['boulders', 59, 14, 2, 1], ['crystal_blue', 64, 33, 2, 1], ['node_crystal', 57, 35, 2, 1],
      ['stalagmite_small', 62, 37, 1, 1], ['barrel', 60, 24, 1, 1], ['crate', 61, 24, 1, 1]);
    c.props.push(['glowshrooms', 24, 11], ['glowshrooms', 53, 12], ['bones', 58, 30], ['pickaxe', 66, 27]);
    c.torches.push([62, 23], [24, 4]);
    c.lights.push([21, 7, 44], [56, 10, 44], [67, 34, 44], [58, 36, 34]);
  }

  // The overworld is one map, west to east: docks, woods, then the city with the Avenues blocks
  // north of it and the fields south of it. Forest fills the north and east edges, and the sea
  // runs from the docks along the south coast to a beach below the woods, where the fields' west
  // path comes out. A new avenue runs along the City/Avenues seam (road at y 51) and a grove fills
  // the corner east of the old town.
  {
    const wilds = (title, [W, H], seed, extra = {}) => ({
      title, size: [W, H], ground: 'forest', paths: [], ponds: [], tall: [], objects: [], bushes: [], stumps: [], flowers: [], exits: [], spawn: [],
      start: { x: 2, y: 2 }, treeKind: (x, y) => (hash(x, y, 61) < 0.55 ? 'tree_pine' : 'tree_oak'),
      trees: (() => {
        const t = [];
        for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (hash(x + seed, y, 94) < 0.82) t.push([x + (hash(x, y, 95) > 0.5 ? 1 : 0), y]);
        return t;
      })(),
      ...extra,
    });
    const shore = (x) => (x < 46 ? -2 : Math.min(30, 2 + (x - 46) * 0.62) + Math.sin(x * 0.35) * 1.1);
    const palms = [];
    const shorePaths = [[96, 19, 84, 18, 2.0], [84, 18, 74, 15.5, 1.6]];
    for (let x = 50; x < 94; x += 5) {
      const px = x + Math.floor(hash(x, 1, 97) * 3), py = Math.floor(shore(x) - 4 - hash(x, 2, 97) * 2);
      if (shorePaths.every((sg) => distSeg(px + 1, py + 0.5, sg) - sg[4] > 1.5)) palms.push(['palm', px, py, 2, 1]);
    }
    const north = wilds('Kingdom Wilds', [96, 52], 1, {
      ponds: [{ cx: 30, cy: 22, rx: 6, ry: 4 }], clearings: [[30, 22, 10], [64, 30, 6]], tall: [[60, 27, 68, 33, 'g']],
      decor: { fern: 160, mushrooms: 40 }, spawn: ['shroom', 'bat', 'bat'],
    });
    const east = wilds('Kingdom Wilds', [16, 36], 2);
    const south = {
      title: 'Kingdom Shore', size: [96, 36], paths: shorePaths, ponds: [], tall: [],
      sea: (x, y) => y > shore(x), beach: (x, y) => y > shore(x) - 6,
      objects: [...palms, ['boulder', 62, 9, 1, 1], ['boulder', 81, 22, 1, 1], ['chest', 77, 14, 1, 1]],
      bushes: [[52, 1], [66, 3], [88, 6]], stumps: [], flowers: [[58, 2], [80, 8], [90, 12]], exits: [], spawn: [], start: { x: 84, y: 18 },
      trees: [[50, 0], [56, 0], [70, 1], [76, 2], [86, 3], [92, 5]], treeKind: () => 'tree_round',
    };
    AREAS.avenues.grid.ys.push(51);
    const world = stitch('Kingdom Realm', [160, 124], [
      { a: AREAS.fields, ox: 96, oy: 88, open: 'nw' },
      { a: AREAS.city, ox: 96, oy: 52, open: 'nsw' },
      { a: AREAS.avenues, ox: 96, oy: 0, open: 's' },
      { a: AREAS.woods, ox: 48, oy: 52, open: 'ew' },
      { a: AREAS.docks, ox: 0, oy: 52, open: 'e' },
      { a: north, ox: 0, oy: 0 },
      { a: east, ox: 144, oy: 88 },
      { a: south, ox: 0, oy: 88 },
    ]);
    for (let y = 54; y < 86; y += 2) for (let x = 144; x < 158; x += 2) if (x === 156 || hash(x, y, 91) < 0.75) world.trees.push([x, y, hash(x, y, 61) > 0.5 ? 'tree_pine' : 'tree_oak']);
    /* The colosseum: a small ring in the grove at the east end of the main street, where the
       cobbles stop (world x 144, z 70). Its two gates face west, back down the street. You
       never go inside it — the pit and the stands are their own areas behind those gates — so
       its footprint is blocked, as a circle. Keep it clear of the overworld's spawn point and
       every arrival spot: an earlier version stood on the fields' spawn and trapped anyone who
       loaded in there. */
    // The red gate is dead ahead at the end of the street, so walking straight down it takes you
    // in; the blue one is a bay round to the left. Each door covers the gate AND the blocked tile
    // in front of it, so you step from open ground straight onto it — a door left inside the
    // footprint can be seen but never reached.
    world.colosseum = { x: 152, z: 70, r: 6 };
    world.doors.push(
      { x: 145, y: 69, w: 2, h: 2, href: '/realm/world3d/?area=arena&from=city', name: 'The Colosseum' },
      { x: 146, y: 74, w: 2, h: 2, href: '/realm/world3d/?area=stands&from=city', name: 'Colosseum Stands' });
    world.arrive.arena = { x: 143, y: 70 };
    world.arrive.stands = { x: 144, y: 75 };
    world.clearings.push([146, 72, 6]); // no grove trees between the road's end and the gates
    world.paths.push([143, 70, 146.5, 70, 2.6]); // and a short run of road up to them
    world.grid.box[3] = 54.2; // the seam avenue and its sidewalk spill just past the Avenues' old edge
    for (const k of ['fields', 'city', 'avenues', 'woods', 'docks']) AREAS[k] = world;
  }
  return AREAS;
}
