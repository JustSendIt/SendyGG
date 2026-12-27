// Send Royale's island: a new one every match, from the match's seed. Pure (no DOM, no three.js): the page draws it and
// the server (game/meta/royale-match.mjs) plays on it, both from the same seed and the same building catalogue, so
// both see the same island to the centimetre.
//
//   const map = createIsland(seed, catalogueOf(manifest.landmarks, rooms, shells))
//     (manifest: models/meta/manifest.json, rooms: models/meta/rooms.json, shells: models/meta/royale-shells.json,
//      which tools/royale-shells.mjs measures from the models: each one's body in the walking band and its door)
//   map.heightAt(x, z)            the ground, metres (the sea's level is 0)
//   map.places                    [{ id, name, kind: city | town | landmark | poi | hamlet, x, z, r, y, ang }]
//   map.pois                      the places to fight over (kind poi; poi: its id in royale/pois.js), each built there
//   map.floorAt(x, z, footY)      the floor a body at footY stands on: a place's deck, roof or step, else the ground
//   map.standAt(x, z, footY)      the same for a person on foot or flying: a building's roof and a post's top hold them too
//   map.pads, map.padAt(x, y, z)  the launch pads [{ x, y, z, r, up, fwd, yaw }]: up (m/s), fwd (m/s toward yaw)
//   map.roads                     [{ id, pts: [[x, z]…], ys: […], w }]   (densified every ROAD_STEP m)
//   map.buildings                 [{ id, key, place, x, z, ry, w, d, h, y, door: [x, z], room }]
//   map.solids                    [{ b, x0, x1, z0, z1, y0, y1, c, s }]  every building as boxes: hollow where its room is
//                                 (and every place's boxes: w, its top a floor; poi, its place; mat)
//   map.chests, map.loot          [{ id, x, y, z, ry?, place, inside }]
//   map.features                  [{ kind: pavilion | lantern | obelisk, x, y, z, place }]  the Crystal Palace's touch on
//                                 each place (a city's glazed pavilion, a town's crystal lantern, a landmark's obelisk)
//   map.posts                     [{ x, z, r, y0, y1 }]   their solid parts, as upright cylinders
//   map.rides                     [{ id, kind: car | moto | bike | atv | sled | jetski, x, y, z, yaw }]  the vehicles,
//                                 parked (a jet ski on the sea by a beach), rolled from a stream of their own
//   map.scatter(x0, z0, size)     the trees and rocks in a square (the same every time): [{ kind, x, z, s, ry }]
//   map.terrain                   what stream-land.js reads (SENDLANDS_TERRAIN's shape)
//
// The island is about 3 km across inside a 4,096 m square of sea: 2 cities, 6–8 towns, 4–6 landmarks, the 30 places to
// fight over and 6–9 hamlets, every one
// on flattened ground, joined by roads; every building one of the Universe's own (models/meta/manifest.json), facing
// its street, with its walk-in room (rooms.json) where the chests and loot lie inside.
import { mulberry } from "../../helpers.js";

import { POIS, poiDef } from "./pois.js";
export const SIZE = 4096;
export const CENTER = SIZE / 2;
export const SEA_Y = 0;
export const ROAD_STEP = 16; // m between a road's points
const CELL = 128; // m: the flatten index's cells
// (towns close enough to run between, owner 2026-12-22; the thirty places to fight over, royale/pois.js, fill the gaps:
// any two places at least the widest blend apart, so no place's levelling reaches into another's)
const KIND = { city: { r: [150, 185], n: 2, gap: 200 }, town: { r: [85, 110], n: [6, 8], gap: 120 }, landmark: { r: [44, 60], n: [4, 6], gap: 150 }, poi: { gap: 60, blend: 30 }, hamlet: { r: [30, 40], n: [6, 9], gap: 80 } };
const HAMLET = ["Farm", "Hollow", "Mill", "Ranch", "Orchard", "Barn"];
export const LOT = 24, STREET = 12; // m: a building's lot along its street, and the street
const BLEND = { place: 55, road: 10 }; // m over which flattened ground meets the country
export const PLAZA = 26, SQUARE = 13; // m: a city's open plaza (its radius) and a town's square (half its length) in the middle
export const PAVILION = { n: 8, r: 7, h: 6.2 }; // a city's crystal pavilion: its columns, their ring's radius, the eaves

const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/** How a roof's heights are written (tools/royale-shells.mjs): a character a cell, so many `unit` m up. */
export const ROOF = { unit: 0.4, code: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_" };
const OVER = 3, SLAB = 0.6; // m: past its walls only what's this far overhead is solid, and this thick
/**
 * A building's roof as boxes in its own frame, from its shell's grid: { eave, boxes: [[x0, x1, z0, z1, y0, y1]] }. Its walls
 * go up to the eave (the lowest its roof comes down to over them, clear of its room's ceiling); the boxes are what stands
 * higher, cells of one height taken together, and what hangs out past its walls.
 */
function roofOf({ n, m, out, top }, [bx0, bx1, bz0, bz1], ceiling) {
  const W = n + 2 * out, D = m + 2 * out, cw = (bx1 - bx0) / n, cd = (bz1 - bz0) / m, H = top.map((row) => [...row].map((ch) => ROOF.code.indexOf(ch) * ROOF.unit));
  const inside = (i, j) => i >= out && i < W - out && j >= out && j < D - out;
  let eave = Infinity;
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) if (inside(i, j)) eave = Math.min(eave, H[j][i]);
  eave = Math.max(eave, ceiling);
  const boxes = [], done = H.map((row) => row.map(() => false));
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const h = H[j][i], own = inside(i, j), same = (a, b) => a < W && b < D && !done[b][a] && H[b][a] === h && inside(a, b) === own;
    if (done[j][i] || h <= (own ? eave + 0.05 : OVER)) continue;
    let a = i + 1, b = j + 1;
    while (same(a, j)) a++;
    for (let ok = true; ok; ) { for (let k = i; k < a; k++) if (!same(k, b)) ok = false; if (ok) b++; }
    for (let q = j; q < b; q++) for (let k = i; k < a; k++) done[q][k] = true;
    boxes.push([bx0 + (i - out) * cw, bx0 + (a - out) * cw, bz0 + (j - out) * cd, bz0 + (b - out) * cd, own ? eave : Math.max(OVER, h - SLAB), h]);
  }
  return { eave, boxes };
}

/** The building catalogue from the manifest's landmarks, their rooms and their shells: sorted, so the page and server
 *  agree. A building with no measured body is left out. */
export function catalogueOf(landmarks, rooms = {}, shells = {}) {
  return Object.keys(landmarks).sort().filter((key) => shells[key]?.body).map((key) => {
    const L = landmarks[key], [w, d] = L.footprint, S = shells[key];
    return { key, file: L.file, w, d, h: S.top ?? L.height, door: S.door ?? L.door ?? [0, d / 2], body: S.body, doorway: L.doorway ?? null, category: L.category ?? null, room: rooms[key] ?? null, roof: S.roof ? roofOf(S.roof, S.body, (rooms[key]?.h ?? 2.7) + 0.3) : null };
  });
}

/** A seeded value noise and its sums. */
function noiseOf(seed) {
  const hash = (ix, iz) => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const value = (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), u), lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
  };
  const fbm = (x, z, oct = 4) => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < oct; o++) (s += a * value(x * f + o * 17.3, z * f - o * 9.1)), (a *= 0.5), (f *= 2.03); return s / (1 - 0.5 ** oct); };
  const ridged = (x, z, oct = 4) => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < oct; o++) (s += a * (1 - Math.abs(value(x * f + o * 31.7, z * f + o * 5.3) * 2 - 1))), (a *= 0.5), (f *= 2.1); return s / (1 - 0.5 ** oct); };
  return { hash, value, fbm, ridged };
}

const PRE = ["Send", "Lumen", "Rocket", "Neon", "Crystal", "Lime", "Comet", "Orbit", "Nova", "Zen", "Star", "Pulse", "Echo", "Glow", "Volt", "Drift", "Hollow", "Ember", "Frost", "Sunny", "Maple", "Copper", "Silver", "Willow", "Cobalt", "Harbor", "Pine", "Amber"];
const SUF = ["ville", "wick", "port", "ton", "field", "haven", "ridge", "falls", "burg", "stead", "brook", "cross", "dale", "gate", "mouth", "shire"];
const THEMES = [["docks", "Docks"], ["farm", "Farm"], ["quarry", "Quarry"], ["lodge", "Lodge"], ["station", "Station"], ["ruins", "Ruins"], ["yard", "Yard"], ["outpost", "Outpost"]];

export function createIsland(seed, catalogue) {
  seed >>>= 0;
  const rand = mulberry(seed ^ 0x5e4d0000);
  const between = (a, b) => a + rand() * (b - a);
  const pickIn = (list) => list[Math.floor(rand() * list.length)];
  const N = noiseOf(seed);

  /* ---------- the country: the coast's line, the hills, a mountain or two ---------- */
  const harm = Array.from({ length: 5 }, (_, k) => ({ f: k + 2, a: between(30, 140) / (k + 1), p: between(0, Math.PI * 2) }));
  const R0 = between(1380, 1520);
  const coastR = (a) => R0 + harm.reduce((s, h) => s + h.a * Math.sin(h.f * a + h.p), 0);
  const peaks = Array.from({ length: rand() < 0.6 ? 1 : 2 }, () => {
    const a = between(0, Math.PI * 2), t = between(0.25, 0.62);
    return { x: CENTER + Math.cos(a) * coastR(a) * t, z: CENTER + Math.sin(a) * coastR(a) * t, r: between(260, 380), h: between(110, 170) };
  });
  const minCoast = R0 - harm.reduce((s, h) => s + Math.abs(h.a), 0);
  /** The ground before any place or road is levelled into it. */
  function country(x, z) {
    const dx = x - CENTER, dz = z - CENTER, r = Math.hypot(dx, dz), t = r / coastR(Math.atan2(dz, dx));
    if (t > 1.3) return -22;
    let inland = 3 + 20 * N.fbm(x / 640, z / 640) + 34 * Math.max(0, N.fbm(x / 300 + 40, z / 300 - 12) - 0.42);
    for (const P of peaks) {
      const d = Math.hypot(x - P.x, z - P.z) / P.r;
      if (d < 2.4) inland += P.h * Math.exp(-d * d) * (0.55 + 0.45 * N.ridged(x / 150, z / 150));
    }
    return lerp(-16, inland, smoothstep(1.03, 0.8, t));
  }

  /* ---------- places: cities first, then towns, then landmarks, spread out over flat ground ---------- */
  const places = [];
  const slopeAt = (x, z) => Math.max(Math.abs(country(x + 20, z) - country(x - 20, z)), Math.abs(country(x, z + 20) - country(x, z - 20))) / 40;
  const usedNames = new Set();
  function nameFor(kind) {
    for (let k = 0; k < 40; k++) {
      const stem = pickIn(PRE);
      const name = kind === "city" ? `${stem} City` : kind === "town" ? `${stem}${pickIn(SUF)}` : kind === "hamlet" ? `${stem} ${pickIn(HAMLET)}` : `${stem} ${pickIn(THEMES)[1]}`;
      if (!usedNames.has(name)) return usedNames.add(name), name;
    }
    return `${pickIn(PRE)} ${places.length + 1}`;
  }
  const poiOrder = POIS.map((P) => [rand(), P]).sort((a, b) => a[0] - b[0]).map((e) => e[1]); // (every one, in a new order)
  for (const kind of ["city", "town", "landmark", "poi", "hamlet"]) {
    const K = KIND[kind], count = kind === "poi" ? poiOrder.length : Array.isArray(K.n) ? K.n[0] + Math.floor(rand() * (K.n[1] - K.n[0] + 1)) : K.n;
    for (let n = 0; n < count; n++) {
      const P = kind === "poi" ? poiOrder[n] : null, r = P ? P.r : between(K.r[0], K.r[1]);
      let best = null, bestScore = -Infinity;
      for (let tries = 0; tries < (P ? 140 : 70); tries++) {
        const a = between(0, Math.PI * 2), t = Math.sqrt(between(0.02, 1)) * 0.86, x = CENTER + Math.cos(a) * coastR(a) * t, z = CENTER + Math.sin(a) * coastR(a) * t;
        if ((coastR(a) - Math.hypot(x - CENTER, z - CENTER)) < r + 70 || country(x, z) < 2) continue;
        const gap = Math.min(...places.map((p) => Math.hypot(p.x - x, p.z - z) - p.r - r), 1e9);
        if (gap < K.gap) continue;
        // (a town: near its neighbours, a short run apart; everything else: spread out)
        const spread = kind === "town" && places.length ? -Math.abs(gap - 150) * 0.004 : Math.min(gap, 700) * 0.002;
        const score = spread - slopeAt(x, z) * 4 - Math.max(0, country(x, z) - 60) * 0.02;
        if (score > bestScore) (bestScore = score), (best = { x, z });
      }
      if (!best) continue;
      const y = Math.max(3, Math.min(70, country(best.x, best.z)));
      const theme = kind === "landmark" ? pickIn(THEMES)[0] : null;
      if (P) places.push({ id: `p${places.length}`, kind, theme, poi: P.id, name: P.name, x: best.x, z: best.z, r, y, ang: between(0, Math.PI * 2), blend: K.blend });
      else places.push({ id: `p${places.length}`, kind, theme, name: nameFor(kind), x: best.x, z: best.z, r, y, ang: between(0, Math.PI) });
    }
  }

  /* ---------- roads: a tree joining every place, and two shortcuts ---------- */
  const edges = [];
  {
    const inTree = new Set([0]);
    while (inTree.size < places.length) {
      let best = null;
      for (const i of inTree) for (let j = 0; j < places.length; j++) if (!inTree.has(j)) {
        const d = Math.hypot(places[i].x - places[j].x, places[i].z - places[j].z);
        if (!best || d < best.d) best = { i, j, d };
      }
      edges.push(best);
      inTree.add(best.j);
    }
    const extra = [];
    for (let i = 0; i < places.length; i++) for (let j = i + 1; j < places.length; j++) if (!edges.some((e) => (e.i === i && e.j === j) || (e.i === j && e.j === i))) extra.push({ i, j, d: Math.hypot(places[i].x - places[j].x, places[i].z - places[j].z) });
    extra.sort((a, b) => a.d - b.d);
    edges.push(...extra.slice(0, 2));
  }
  const roads = edges.map((e, k) => {
    const A = places[e.i], B = places[e.j], dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const into = (P) => (P.kind === "poi" ? P.r : P.r * 0.8); // (to a place to fight over: its edge, not through it)
    const from = [A.x + ux * into(A), A.z + uz * into(A)], to = [B.x - ux * into(B), B.z - uz * into(B)];
    const ctrl = [from];
    for (let m = 1; m <= 3; m++) {
      const t = m / 4, off = between(-1, 1) * Math.min(90, L * 0.08);
      let x = lerp(from[0], to[0], t) - uz * off, z = lerp(from[1], to[1], t) + ux * off;
      for (let g = 0; g < 8 && country(x, z) < 1.5; g++) (x = lerp(x, CENTER, 0.12)), (z = lerp(z, CENTER, 0.12)); // (pulled inland off the beach)
      ctrl.push([x, z]);
    }
    ctrl.push(to);
    const pts = [];
    for (let s = 0; s < ctrl.length - 1; s++) {
      const [ax, az] = ctrl[s], [bx, bz] = ctrl[s + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / ROAD_STEP));
      for (let q = 0; q < n; q++) pts.push([lerp(ax, bx, q / n), lerp(az, bz, q / n)]);
    }
    pts.push(to);
    // its level: the country along it, smoothed, held over the sea's edge, meeting each place at its own level
    const raw = pts.map(([x, z]) => Math.max(1.6, country(x, z)));
    const ys = raw.map((_, i) => { let s = 0, c = 0; for (let k = -6; k <= 6; k++) { const v = raw[i + k]; if (v != null) (s += v), c++; } return s / c; });
    const ramp = Math.min(6, Math.floor(ys.length / 3));
    for (let i = 0; i < ramp; i++) { const t = smoothstep(0, ramp, i); ys[i] = lerp(A.y, ys[i], t); ys[ys.length - 1 - i] = lerp(B.y, ys[ys.length - 1 - i], t); }
    return { id: `r${k}`, a: A.id, b: B.id, pts, ys, w: 9 };
  });

  /* ---------- the flatten index: which places and road stretches touch each 128 m cell ---------- */
  const CN = SIZE / CELL, cells = new Map();
  const addTo = (x0, z0, x1, z1, item) => {
    for (let j = Math.max(0, Math.floor(z0 / CELL)); j <= Math.min(CN - 1, Math.floor(z1 / CELL)); j++)
      for (let i = Math.max(0, Math.floor(x0 / CELL)); i <= Math.min(CN - 1, Math.floor(x1 / CELL)); i++) {
        const k = j * CN + i;
        let list = cells.get(k);
        if (!list) cells.set(k, (list = { roads: [], places: [] }));
        if (item.place) list.places.push(item.place);
        else if (!list.roads.some((s) => s.road === item.road && s.i === item.i)) list.roads.push(item);
      }
  };
  for (const p of places) { const R = p.r + (p.blend ?? BLEND.place); addTo(p.x - R, p.z - R, p.x + R, p.z + R, { place: p }); }
  for (const R of roads) for (let i = 0; i < R.pts.length - 1; i++) {
    const [ax, az] = R.pts[i], [bx, bz] = R.pts[i + 1], m = R.w / 2 + BLEND.road;
    addTo(Math.min(ax, bx) - m, Math.min(az, bz) - m, Math.max(ax, bx) + m, Math.max(az, bz) + m, { road: R, i });
  }
  const NONE = { roads: [], places: [] };
  const near = (x, z) => cells.get(Math.floor(z / CELL) * CN + Math.floor(x / CELL)) ?? NONE;

  /** The ground's height at (x, z): the country, levelled under the roads and the places. */
  function heightAt(x, z) {
    let h = country(x, z);
    const c = near(x, z);
    if (c.roads.length) {
      let bd = Infinity, by = 0;
      for (const s of c.roads) {
        const [ax, az] = s.road.pts[s.i], [bx, bz] = s.road.pts[s.i + 1], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), d = Math.hypot(x - ax - ex * t, z - az - ez * t);
        if (d < bd) (bd = d), (by = lerp(s.road.ys[s.i], s.road.ys[s.i + 1], t));
      }
      const hw = 4.5;
      if (bd < hw + BLEND.road) h = lerp(by, h, smoothstep(hw, hw + BLEND.road, bd));
    }
    for (const p of c.places) {
      const d = Math.hypot(x - p.x, z - p.z);
      const B = p.blend ?? BLEND.place;
      if (d < p.r + B) h = lerp(p.y, h, smoothstep(p.r, p.r + B, d));
    }
    return h;
  }
  /** On a road (its paving), within `pad` m of its edge? */
  function roadAt(x, z, pad = 0) {
    for (const s of near(x, z).roads) {
      const [ax, az] = s.road.pts[s.i], [bx, bz] = s.road.pts[s.i + 1], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
      if (Math.hypot(x - ax - ex * t, z - az - ez * t) < s.road.w / 2 + pad) return true;
    }
    return false;
  }
  const placeAt = (x, z, pad = 0) => near(x, z).places.find((p) => Math.hypot(x - p.x, z - p.z) < p.r + pad) ?? null;

  /* ---------- buildings: each place's streets and lots ---------- */
  const buildings = [];
  const rot = (lx, lz, ry) => [lx * Math.cos(ry) + lz * Math.sin(ry), -lx * Math.sin(ry) + lz * Math.cos(ry)]; // (three.js: a turn of ry about +y)
  function put(p, cx, cz, faceX, faceZ, used) {
    // the door (local +z) toward (faceX, faceZ); one of the place's buildings not used there yet, while any is left
    const ry = Math.atan2(faceX, faceZ);
    let pool = catalogue.filter((b) => !used.has(b.key) && b.room);
    if (!pool.length) pool = catalogue.filter((b) => b.room);
    const b = pickIn(pool);
    used.add(b.key);
    const [dx, dz] = rot(b.door[0], b.door[1], ry);
    buildings.push({ id: `b${buildings.length}`, key: b.key, place: p.id, x: cx, z: cz, ry, w: b.w, d: b.d, h: b.h, y: p.y, door: [cx + dx, cz + dz], body: b.body, room: b.room, roof: b.roof, doorway: b.doorway });
  }
  const inside = (p, x, z, half) => Math.hypot(x - p.x, z - p.z) + half < p.r;
  const street = []; // [{ place, x, z }]: open street spots (loot and chests out in the open)
  for (const p of places) {
    if (p.kind === "poi") continue; // (its own build: below)
    const used = new Set(), c = Math.cos(p.ang), s = Math.sin(p.ang), at = (u, v) => [p.x + u * c - v * s, p.z + u * s + v * c];
    if (p.kind === "city") {
      // rows of lots back to back between streets: [street][lot][lot][street]…, every lot facing its street
      const pitch = 2 * LOT + STREET;
      for (let v0 = -p.r; v0 <= p.r; v0 += pitch) for (let u = -p.r + LOT / 2; u <= p.r - LOT / 2; u += LOT) {
        for (const [v, face] of [[v0 + STREET + LOT / 2, -1], [v0 + STREET + LOT * 1.5, 1]]) {
          const [x, z] = at(u, v);
          if (!inside(p, x, z, LOT * 0.72) || Math.hypot(u, v) < PLAZA) continue; // (the plaza: its pavilion)
          if (rand() < 0.16) { street.push({ place: p.id, x, z }); continue; } // (a plaza)
          const [fx, fz] = [-s * face, c * face];
          put(p, x, z, fx, fz, used);
        }
        const [sx, sz] = at(u, v0 + STREET / 2);
        if (inside(p, sx, sz, 4)) street.push({ place: p.id, x: sx, z: sz });
      }
    } else if (p.kind === "town") {
      // a main street through the middle, lots either side, and a short cross street
      for (let u = -p.r + LOT / 2; u <= p.r - LOT / 2; u += LOT + 2) for (const side of [-1, 1]) {
        const [x, z] = at(u, side * (STREET / 2 + LOT / 2));
        if (!inside(p, x, z, LOT * 0.7) || Math.abs(u) < SQUARE || rand() < 0.18) continue; // (the square: its lantern)
        put(p, x, z, -s * -side, c * -side, used);
      }
      for (const side of [-1, 1]) for (const k of [1, 2]) {
        const [x, z] = at(side * (STREET / 2 + LOT / 2), k * (LOT + 4) + STREET / 2);
        if (inside(p, x, z, LOT * 0.7) && rand() < 0.7) put(p, x, z, c * -side, s * -side, used);
      }
      for (let u = -p.r + 10; u <= p.r - 10; u += 22) { const [x, z] = at(u, 0); street.push({ place: p.id, x, z }); }
    } else {
      // a landmark: a few buildings round a yard, facing in (a hamlet: one to three)
      const n = (p.kind === "hamlet" ? 1 : 2) + Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) {
        const a = p.ang + (k / n) * Math.PI * 2, rr = p.r - LOT * 0.62, x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        put(p, x, z, -Math.cos(a), -Math.sin(a), used);
      }
      street.push({ place: p.id, x: p.x + 4, z: p.z });
    }
  }

  /* ---------- the Crystal Palace's touch: a feature in the middle of every place ---------- */
  const features = [], posts = [];
  for (const p of places) {
    if (p.kind === "poi") continue;
    const kind = p.kind === "city" ? "pavilion" : p.kind === "town" || p.kind === "hamlet" ? "lantern" : "obelisk";
    features.push({ kind, x: p.x, y: p.y, z: p.z, place: p.id, ry: p.ang });
    if (kind === "pavilion") for (let k = 0; k < PAVILION.n; k++) { const a = p.ang + (k / PAVILION.n) * Math.PI * 2 + Math.PI / PAVILION.n; posts.push({ x: p.x + Math.cos(a) * PAVILION.r, z: p.z + Math.sin(a) * PAVILION.r, r: 0.32, y0: p.y, y1: p.y + PAVILION.h }); }
    else if (kind === "lantern") posts.push({ x: p.x, z: p.z, r: 0.3, y0: p.y, y1: p.y + 4.6 });
    else posts.push({ x: p.x, z: p.z, r: 1.1, y0: p.y, y1: p.y + 9 });
  }

  /* ---------- the buildings as boxes: the body, hollow where its room and its way in are ---------- */
  // The body's plan is cut on every edge of the room and the vestibule; each cell is solid from the ground to the roof,
  // or (in the room or the way in) only above its ceiling; a row's neighbouring cells of one kind merge into one box.
  // Up to its eave, that is; over it, its roof as its model has it (roofOf). A top with no more building over it holds you.
  const solids = [];
  for (const b of buildings) {
    const [bx0, bx1, bz0, bz1] = b.body, R = b.room, top = b.roof?.eave ?? b.h;
    const box = (x0, x1, z0, z1, y0, y1) => { if (x1 - x0 > 0.05 && z1 - z0 > 0.05 && y1 - y0 > 0.05) solids.push({ b: b.id, x0, x1, z0, z1, y0: b.y + y0, y1: b.y + y1, roof: y1 === top, c: Math.cos(b.ry), s: Math.sin(b.ry), x: b.x, z: b.z }); };
    for (const r of b.roof?.boxes ?? []) box(...r), (solids[solids.length - 1].roof = true);
    if (!R) { box(bx0, bx1, bz0, bz1, 0, top); continue; }
    const [rx0, rx1, rz0, rz1] = R.box, [vx0, vx1, vz0, vz1] = R.vest ?? [rx0, rx1, rz1, bz1], dh = b.doorway?.[1] ?? 3.5;
    const cut = (list, a, z) => [...new Set(list.map((v) => Math.max(a, Math.min(z, v))))].sort((p, q) => p - q);
    const xs = cut([bx0, bx1, rx0, rx1, vx0, vx1], bx0, bx1), zs = cut([bz0, bz1, rz0, rz1, vz0, vz1], bz0, bz1);
    for (let j = 0; j < zs.length - 1; j++) {
      let run = null; // [x0, floor] of the row's open run
      const shut = (x1) => { if (run) box(run[0], x1, zs[j], zs[j + 1], run[1], top); run = null; };
      for (let i = 0; i < xs.length - 1; i++) {
        const mx = (xs[i] + xs[i + 1]) / 2, mz = (zs[j] + zs[j + 1]) / 2;
        const inRoom = mx > rx0 && mx < rx1 && mz > rz0 && mz < rz1, inVest = mx > vx0 && mx < vx1 && mz > vz0 && mz < vz1;
        const floor = inRoom ? R.h : inVest ? Math.min(dh, R.h) : 0;
        if (run && run[1] !== floor) shut(xs[i]);
        if (!run) run = [xs[i], floor];
      }
      shut(xs[xs.length - 1]);
    }
  }

  /* ---------- the thirty places to fight over: their kit's boxes and posts, turned and set down on their level ---------- */
  // A box's top is a floor (w: floorAt); a box of "none" stops you but isn't drawn (under a shape, royale/poi3d.js).
  const pads = [], poiMarks = [];
  for (const p of places) {
    if (p.kind !== "poi") continue;
    const D = poiDef(p.poi), c = Math.cos(p.ang), s = Math.sin(p.ang), at = (lx, lz) => { const [dx, dz] = rot(lx, lz, p.ang); return [p.x + dx, p.z + dz]; };
    for (const [x0, z0, x1, z1, y0, y1, mat] of D.boxes) {
      const [x, z] = at((x0 + x1) / 2, (z0 + z1) / 2), hw = (x1 - x0) / 2, hd = (z1 - z0) / 2;
      solids.push({ b: `poi:${p.id}`, poi: p.id, w: true, mat, x0: -hw, x1: hw, z0: -hd, z1: hd, y0: p.y + y0, y1: p.y + y1, c, s, x, z });
    }
    for (const [lx, lz, r, y0, y1, mat] of D.posts) { const [x, z] = at(lx, lz); posts.push({ x, z, r, y0: p.y + y0, y1: p.y + y1, poi: p.id, mat }); }
    for (const q of D.marks.pads) { const [x, z] = at(q.x, q.z); pads.push({ x, y: p.y + q.y, z, r: q.r, up: q.up, fwd: q.fwd, yaw: q.yaw + p.ang, place: p.id }); }
    poiMarks.push([p, D.marks, at]);
  }
  /** A world point in a solid's own frame. */
  const local = (o, x, z) => { const dx = x - o.x, dz = z - o.z; return [dx * o.c - dz * o.s, dx * o.s + dz * o.c]; };
  // every solid and post in the 16 m cells its turned footprint (and the widest pad asked of it) reaches
  const G = 16, GN = Math.ceil(SIZE / G), REACH = 2.5, grid = new Map();
  const file = (o, ex) => {
    for (let j = Math.max(0, Math.floor((o.z - ex) / G)); j <= Math.min(GN - 1, Math.floor((o.z + ex) / G)); j++)
      for (let i = Math.max(0, Math.floor((o.x - ex) / G)); i <= Math.min(GN - 1, Math.floor((o.x + ex) / G)); i++) {
        const k = j * GN + i;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(o);
      }
  };
  for (const o of solids) file(o, Math.hypot(Math.max(-o.x0, o.x1), Math.max(-o.z0, o.z1)) + REACH);
  for (const o of posts) file(o, o.r + REACH);
  const EMPTY = [];
  const nearOf = (x, z, pad) => (pad > REACH ? null : grid.get(Math.floor(z / G) * GN + Math.floor(x / G)) ?? EMPTY);
  const inBox = (o, x, z, pad) => { const [lx, lz] = local(o, x, z); return lx > o.x0 - pad && lx < o.x1 + pad && lz > o.z0 - pad && lz < o.z1 + pad; };
  /** Is (x, y, z) inside any building's (or place's) solid part? */
  function solidAt(x, y, z, pad = 0) {
    for (const o of nearOf(x, z, pad) ?? solids) if (o.x0 !== undefined && y >= o.y0 - pad && y <= o.y1 + pad && inBox(o, x, z, pad)) return o;
    return null;
  }
  function postAt(x, y, z, pad = 0) {
    for (const o of nearOf(x, z, pad) ?? posts) if (o.r !== undefined && y > o.y0 - pad && y < o.y1 + pad && Math.hypot(x - o.x, z - o.z) < o.r + pad) return o;
    return null;
  }
  /**
   * The floor a body at footY stands on at (x, z): the highest top of a place's box no more than a step over its feet
   * (its edges count, as the page's colliders have it), else the ground.
   */
  function floorAt(x, z, footY = -Infinity, step = 0.6) {
    let best = heightAt(x, z);
    for (const o of nearOf(x, z, 0)) if (o.w && o.y1 > best && o.y1 <= footY + step) { const [lx, lz] = local(o, x, z); if (lx >= o.x0 && lx <= o.x1 && lz >= o.z0 && lz <= o.z1) best = o.y1; }
    return best;
  }
  /** floorAt, with the roofs and the posts' tops: what someone with a jetpack comes down on (the page's colliders: roof). */
  function standAt(x, z, footY = -Infinity, step = 0.6) {
    let best = floorAt(x, z, footY, step);
    for (const o of nearOf(x, z, 0)) {
      if (o.y1 <= best || o.y1 > footY + step) continue;
      if (o.r !== undefined ? Math.hypot(x - o.x, z - o.z) <= o.r : o.roof && inBox(o, x, z, 0)) best = o.y1;
    }
    return best;
  }
  /** The launch pad (x, y, z) stands on, or null. */
  const padAt = (x, y, z) => pads.find((q) => Math.abs(y - q.y) < 1 && Math.hypot(x - q.x, z - q.z) < q.r + 0.4) ?? null;

  /* ---------- chests and loot: inside the rooms, along the streets ---------- */
  // In a room: down its aisle, from the door to the counter, where its furniture never stands (rooms-in.js builds it
  // round you, the page's walk-in room: ROOM.aisle 1.3 m either side of the doorway's middle, the counter 3.2 m deep at
  // the back), so nothing lies hidden in a sofa or under the counter.
  const AISLE = 1.3, COUNTER = 3.2;
  const chests = [], loot = [];
  for (const b of buildings) {
    if (!b.room) continue;
    const [rx0, rx1, rz0, rz1] = b.room.box, spot = (lx, lz) => { const [dx, dz] = rot(lx, lz, b.ry); return [b.x + dx, b.z + dz]; };
    const V = b.room.vest ?? [rx0, rx1], ax = Math.max(rx0 + 0.9, Math.min(rx1 - 0.9, (V[0] + V[1]) / 2)), half = Math.min(AISLE - 0.35, (rx1 - rx0) / 2 - 0.6);
    const zIn = Math.min(rz0 + COUNTER + 0.6, rz1 - 0.8), zOut = Math.max(zIn, rz1 - 0.7);
    if (rand() < 0.22) { const [x, z] = spot(ax + (rand() < 0.5 ? -1 : 1) * Math.min(0.55, half), zIn); chests.push({ id: `c${chests.length}`, x, y: b.y, z, ry: b.ry, place: b.place, inside: b.id }); }
    const n = 1 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) { const [x, z] = spot(ax + (rand() * 2 - 1) * half, lerp(zIn + 0.4, zOut, rand())); loot.push({ id: `l${loot.length}`, x, y: b.y, z, place: b.place, inside: b.id }); }
  }
  for (const [p, mk, at] of poiMarks) {
    for (const [lx, lz, y] of mk.loot) { const [x, z] = at(lx, lz); loot.push({ id: "", x, y: p.y + y, z, place: p.id, inside: null }); }
    for (const [lx, lz, y, ry] of mk.chests) { const [x, z] = at(lx, lz); chests.push({ id: "", x, y: p.y + y, z, ry: ry + p.ang, place: p.id, inside: null }); }
  }
  for (const p of places) if (p.kind === "city") chests.push({ id: "", x: p.x, y: p.y, z: p.z, ry: p.ang, place: p.id, inside: null, hub: true }); // (under the pavilion)
  for (const s of street) {
    const sy = places.find((p) => p.id === s.place).y + 1;
    if (solidAt(s.x, sy, s.z, 1) || postAt(s.x, sy, s.z, 1.2) || Math.hypot(s.x - places.find((p) => p.id === s.place).x, s.z - places.find((p) => p.id === s.place).z) < 2) continue;
    const y = heightAt(s.x, s.z);
    if (rand() < 0.2) chests.push({ id: `c${chests.length}`, x: s.x, y, z: s.z, ry: rand() * Math.PI * 2, place: s.place, inside: null });
    else loot.push({ id: `l${loot.length}`, x: s.x, y, z: s.z, place: s.place, inside: null });
  }
  // a few out in the wild: by the roads, so a long walk can turn something up
  for (const R of roads) for (let i = 8; i < R.pts.length - 8; i += 14) {
    const [x, z] = R.pts[i], [x1, z1] = R.pts[i + 1], dx = x1 - x, dz = z1 - z, l = Math.hypot(dx, dz) || 1, side = rand() < 0.5 ? -1 : 1;
    const px = x - (dz / l) * side * 7, pz = z + (dx / l) * side * 7;
    if (country(px, pz) < 1) continue;
    (rand() < 0.2 ? chests : loot).push({ id: "", x: px, y: heightAt(px, pz), z: pz, place: null, inside: null });
  }
  chests.forEach((c, i) => (c.id = `c${i}`));
  loot.forEach((l, i) => (l.id = `l${i}`));

  /* ---------- trees and rocks: the same in any square every time, never on a road, a place or the beach ---------- */
  const TREE_STEP = 9;
  function scatter(x0, z0, size) {
    const out = [];
    for (let gz = Math.floor(z0 / TREE_STEP); gz < Math.ceil((z0 + size) / TREE_STEP); gz++)
      for (let gx = Math.floor(x0 / TREE_STEP); gx < Math.ceil((x0 + size) / TREE_STEP); gx++) {
        const r1 = N.hash(gx, gz + 7919), x = (gx + N.hash(gx + 31, gz)) * TREE_STEP, z = (gz + N.hash(gx, gz + 57)) * TREE_STEP;
        if (x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) continue;
        const h = heightAt(x, z);
        if (h < 2.2 || placeAt(x, z, 8) || roadAt(x, z, 3)) continue;
        const forest = N.fbm(x / 260 + 3.1, z / 260 - 7.7, 3), steep = slopeLocal(x, z);
        if (steep > 0.9) continue;
        if (r1 < 0.02 + steep * 0.08) out.push({ kind: "rock", x, z, y: h, s: 0.7 + N.hash(gx + 3, gz + 5) * 1.6, ry: N.hash(gx + 9, gz) * 6.283 });
        else if (r1 < 0.02 + Math.max(0, forest - 0.42) * 1.6 && h < 125) out.push({ kind: h > 85 ? "pine" : N.hash(gx, gz + 3) < 0.5 ? "oak" : "birch", x, z, y: h, s: 0.8 + N.hash(gx + 1, gz + 2) * 0.6, ry: N.hash(gx + 9, gz + 4) * 6.283 });
      }
    return out;
  }
  const slopeLocal = (x, z) => Math.max(Math.abs(heightAt(x + 2, z) - heightAt(x - 2, z)), Math.abs(heightAt(x, z + 2) - heightAt(x, z - 2))) / 4;


  /* ---------- the rides: every one of the Universe's vehicles, parked where it makes sense (the owner, 2026-12-15) ---------- */
  // (a random stream of their own, rolled after everything else: a ride never moves a chest, a tree or a building)
  const rr = mulberry((seed ^ 0x7e41c0de) >>> 0);
  const rides = []; // [{ id, kind, x, y, z, yaw }]
  const CLEAR = 3; // m from any chest or loot
  /** Parks a `kind` at (x, z) or within a few metres of it: on open, gentle ground (a jet ski: on the sea near the shore). */
  function park(kind, x, z, yaw = rr() * Math.PI * 2) {
    for (let k = 0; k < 10; k++) {
      const px = x + (k ? (rr() - 0.5) * 5 * k : 0), pz = z + (k ? (rr() - 0.5) * 5 * k : 0), h = heightAt(px, pz);
      if (kind === "jetski" ? !(h < SEA_Y - 1.2 && h > SEA_Y - 8) : h < SEA_Y + 0.8 || slopeLocal(px, pz) > 0.32) continue;
      const y = kind === "jetski" ? SEA_Y : h;
      if (kind !== "jetski" && (solidAt(px, y + 1, pz, 1.8) || postAt(px, y + 1, pz, 1.8))) continue;
      if (rides.some((r) => Math.hypot(r.x - px, r.z - pz) < 5)) continue;
      if (kind !== "jetski" && (chests.some((c) => Math.hypot(c.x - px, c.z - pz) < CLEAR) || loot.some((l) => Math.hypot(l.x - px, l.z - pz) < CLEAR))) continue; // (never parked on a chest or loot: it would hide it)
      rides.push({ id: `v${rides.length}`, kind, x: Math.round(px * 100) / 100, y: Math.round(y * 100) / 100, z: Math.round(pz * 100) / 100, yaw: Math.round(yaw * 1000) / 1000 });
      return true;
    }
    return false;
  }
  const RIDES_AT = { city: ["car", "car", "car", "moto", "moto", "bike"], town: ["car", "moto", "atv"], hamlet: [["atv", "bike"]] };
  const THEME_RIDES = { farm: ["atv", "atv"], quarry: ["atv", "moto"], lodge: ["sled", "bike"], station: ["sled", "car"], outpost: ["sled", "atv"], ruins: ["moto", "bike"], yard: ["car", "moto"], docks: ["moto", "car"] };
  for (const P of places) {
    const want = (P.kind === "landmark" ? THEME_RIDES[P.theme] ?? ["atv"] : RIDES_AT[P.kind] ?? []).map((k) => (Array.isArray(k) ? k[Math.floor(rr() * k.length)] : k));
    const spots = street.filter((q) => q.place === P.id);
    for (const kind of want) {
      const q = spots.length ? spots.splice(Math.floor(rr() * spots.length), 1)[0] : null;
      const a = rr() * Math.PI * 2, at = q ?? { x: P.x + Math.cos(a) * P.r * 0.6, z: P.z + Math.sin(a) * P.r * 0.6 };
      park(kind, at.x, at.z, kind === "car" ? P.ang + (rr() < 0.5 ? 0 : Math.PI) : undefined);
    }
  }
  for (const [p, mk, at] of poiMarks) for (const [kind, lx, lz, yaw] of mk.rides) { const [x, z] = at(lx, lz); park(kind, x, z, yaw + p.ang); }
  // up the mountains: snowmobiles and a bike or two on the slopes
  for (const K of peaks) for (let i = 0; i < 4; i++) {
    const a = rr() * Math.PI * 2, d = K.r * (0.35 + rr() * 0.4);
    park(i < 3 ? "sled" : "bike", K.x + Math.cos(a) * d, K.z + Math.sin(a) * d);
  }
  // jet skis just off the beaches, all round the island
  for (let i = 0, n = 8; i < n; i++) {
    const a = ((i + rr() * 0.6) / n) * Math.PI * 2, R = coastR(a);
    for (let f = 0.92; f < 1.12; f += 0.01) {
      const x = CENTER + Math.cos(a) * R * f, z = CENTER + Math.sin(a) * R * f;
      if (heightAt(x, z) < SEA_Y - 1.6) { park("jetski", x, z, a); break; }
    }
  }

  const seaAt = (x, z) => country(x, z) < SEA_Y - 0.5 && Math.hypot(x - CENTER, z - CENTER) > minCoast * 0.7;
  const map = {
    seed, size: [SIZE, SIZE], center: [CENTER, CENTER], SEA_Y, coastR, minCoast,
    peaks, places, roads, buildings, solids, chests, loot, features, posts, rides, pads,
    pois: places.filter((p) => p.kind === "poi"),
    country, heightAt, roadAt, placeAt, solidAt, postAt, floorAt, standAt, padAt, seaAt, scatter, local,
    /** Can a body stand at (x, z) (not in the sea)? */
    landAt: (x, z) => heightAt(x, z) > SEA_Y + 0.2,
  };
  return map;
}
