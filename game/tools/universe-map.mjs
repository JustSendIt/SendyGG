// The 2D map's data (/map: js/engine/art/universe.js lays it out, terrain.js draws it): where everything in Sendy Universe stands, taken from
// the 3D world's own layout and mountains, so the two are always one place. A page that shows a map mustn't build a
// world to do it (the layout takes a third of a second here, the mountains far longer), so it's worked out here once.
// Writes public/meta/universe-map.json; game/meta/test/universe-map.test.mjs fails when it's out of date.
//   node game/tools/universe-map.mjs [--check]   (--check: fails when the file is out of date)
//
// All in the world's own meters, x east and z south (so north is up). A line or a shape is one flat list, whole
// numbers of `unit` m: its first point, then the way to each next one. Everything here is public: a door only the
// owner's account has (a portal to a land that isn't open) is left out.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { locationsOf } from "./universe-twins.mjs";
import { QUAD } from "../public/js/meta/atv/site.js";
import { biomeOf } from "../public/js/meta/biomes.js";
import { CIRCUIT, TRACK, polar } from "../public/js/meta/circuit/track.js";
import { edgeOf } from "../public/js/meta/edge.js";
import { buildSpiral } from "../public/js/meta/layout-spiral.js";
import { spireOf, SPIRE } from "../public/js/meta/peak/site.js";
import { ISLAND_AT, PARKS } from "../public/js/meta/skate/park.js";
import { findPeaks, reliefGrid } from "../public/js/meta/ski/minimap.js";
import { GONDOLAS, mountainsOf, skyPortOf } from "../public/js/meta/ski/resort.js";
import { ARENA, outline } from "../public/js/meta/sports/arenas.js";
import { bridgesOf, groundOf } from "../public/js/meta/sports/bridges.js";
import { stadiumsOf } from "../public/js/meta/sports/stadiums.js";
import { DISTRICTS } from "../public/js/meta/worlds.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => JSON.parse(readFileSync(path.join(GAME, rel), "utf8"));
const OUT = path.join(GAME, "public/meta/universe-map.json");
const SEA = -2.2; // the water's height (js/meta/waves.js WATER_Y)
const r1 = (v) => Math.round(v * 10) / 10 + 0;
const deg = (a) => Math.round((((a * 180) / Math.PI) % 360) + 360) % 360;

/** The jet ski course's gates, start arch and dock (js/meta/jetski/course.js COURSE: read, not imported, as it draws too). */
export function courseOf(src = readFileSync(path.join(GAME, "public/js/meta/jetski/course.js"), "utf8")) {
  const at = src.indexOf("gates: ["), gates = [...src.slice(at, src.indexOf("\n  ],", at)).matchAll(/\{ x: (-?[\d.]+), z: (-?[\d.]+), to: \[(-?[\d.]+), (-?[\d.]+)\], w: ([\d.]+)/g)].map((m) => m.slice(1).map(Number));
  const d = /dock: \{ x: (-?[\d.]+), z: (-?[\d.]+), len: ([\d.]+), width: ([\d.]+) \}/.exec(src);
  const ramps = [...src.matchAll(/\{ id: "[a-z]+", name: "[^"]+", x: (-?[\d.]+), z: (-?[\d.]+), to: \[(-?[\d.]+), (-?[\d.]+)\], len: ([\d.]+)/g)].map((m) => m.slice(1).map(Number));
  return { gates, ramps, dock: d.slice(1).map(Number) };
}

// --- lines ------------------------------------------------------------------------------------------------------------
/** The points of a line that matter: none left out is further than `tol` from the line through the rest. */
export function thin(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length), jobs = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (jobs.length) {
    const [a, b] = jobs.pop(), [ax, az] = pts[a], [bx, bz] = pts[b], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
    let far = tol, at = 0;
    for (let i = a + 1; i < b; i++) {
      const [x, z] = pts[i], t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0, d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d > far) (far = d), (at = i);
    }
    if (at) (keep[at] = 1), jobs.push([a, at], [at, b]);
  }
  return pts.filter((_, i) => keep[i]);
}
/** A closed shape's, whose first point isn't special: thinned from its two points furthest apart. */
const thinLoop = (pts, tol) => {
  let far = 0, at = 0;
  pts.forEach(([x, z], i) => { const d = Math.hypot(x - pts[0][0], z - pts[0][1]); if (d > far) (far = d), (at = i); });
  return [...thin(pts.slice(0, at + 1), tol), ...thin([...pts.slice(at), pts[0]], tol).slice(1, -1)];
};
/** Points → one flat list, in whole units, each the way on from the last. */
export function pack(pts, unit) {
  const out = [];
  let px = 0, pz = 0;
  for (const [x, z] of pts) {
    const qx = Math.round(x / unit), qz = Math.round(z / unit);
    if (out.length && qx === px && qz === pz) continue;
    out.push(qx - px, qz - pz);
    (px = qx), (pz = qz);
  }
  return out;
}

/**
 * Every line round where a grid's field is under `level` (marching squares): outer edges and the holes in them alike
 * (js/meta/layout.js contours fills the holes: the mountains are a ring). A grid: { w, h, x0, z0, res, f }.
 */
export function rings({ w, h, x0, z0, res, f }, level) {
  const at = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 1e3 : f[j * w + i] - level);
  const next = new Map(), pts = new Map();
  const cut = (i, j, down) => { // the crossing on the side from (i, j) to its neighbour right, or down
    const k = `${i},${j},${down ? 1 : 0}`;
    if (!pts.has(k)) {
      const a = at(i, j), b = down ? at(i, j + 1) : at(i + 1, j), t = a / (a - b);
      pts.set(k, [x0 + (i + (down ? 0 : t)) * res, z0 + (j + (down ? t : 0)) * res]);
    }
    return k;
  };
  for (let j = -1; j < h; j++)
    for (let i = -1; i < w; i++) {
      const a = at(i, j) < 0, b = at(i + 1, j) < 0, c = at(i + 1, j + 1) < 0, d = at(i, j + 1) < 0;
      if (a === b && b === c && c === d) continue;
      const N = () => cut(i, j, 0), E = () => cut(i + 1, j, 1), S = () => cut(i, j + 1, 0), W = () => cut(i, j, 1);
      // (inside on the left of each step)
      const go = (p, q) => next.set(p, q);
      const k = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
      if (k === 8) go(N(), W()); else if (k === 4) go(E(), N()); else if (k === 2) go(S(), E()); else if (k === 1) go(W(), S());
      else if (k === 12) go(E(), W()); else if (k === 6) go(S(), N()); else if (k === 3) go(W(), E()); else if (k === 9) go(N(), S());
      else if (k === 14) go(S(), W()); else if (k === 7) go(W(), N()); else if (k === 11) go(N(), E()); else if (k === 13) go(E(), S());
      else if (k === 10) go(N(), E()), go(S(), W()); else go(E(), S()), go(W(), N());
    }
  const loops = [];
  while (next.size) {
    const first = next.keys().next().value, loop = [];
    let k = first;
    while (k !== undefined && next.has(k)) {
      loop.push(pts.get(k));
      const q = next.get(k);
      next.delete(k);
      k = q;
    }
    if (loop.length > 3) loops.push(loop);
  }
  return loops;
}
const areaOf = (pts) => Math.abs(pts.reduce((s, [x, z], i) => { const [a, b] = pts[(i + 1) % pts.length]; return s + x * b - a * z; }, 0)) / 2;
/** A loop with its corners rounded off, once round. */
const round = (pts) => pts.map(([x, z], i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return [(a[0] + 2 * x + b[0]) / 4, (a[1] + 2 * z + b[1]) / 4]; });
const shapes = (grid, level, { tol, unit, least = 0, times = 1 }) =>
  rings(grid, level).filter((l) => areaOf(l) >= least).map((l) => { for (let k = 0; k < times; k++) l = round(l); return pack(thinLoop(l, tol), unit); }).filter((l) => l.length > 6);

/** The streets as whole lines: the layout's short pieces joined end to end by their name. */
export function streets(roads) {
  const by = new Map(), key = (x, z) => `${Math.round(x * 50)},${Math.round(z * 50)}`;
  for (const [ax, az, bx, bz, name, , wide] of Object.values(roads).flat()) {
    if (!by.has(name)) by.set(name, { wide, from: new Map(), to: new Set() });
    const S = by.get(name), a = key(ax, az), b = key(bx, bz);
    if (a === b) continue;
    if (!S.from.has(a)) S.from.set(a, []);
    S.from.get(a).push([[ax, az], [bx, bz], b]);
    S.to.add(b);
  }
  const out = [];
  for (const [name, S] of by) {
    const run = (k) => {
      const pts = [];
      for (let list; (list = S.from.get(k))?.length; ) {
        const [p, q, b] = list.shift();
        if (!pts.length) pts.push(p);
        pts.push(q);
        k = b;
      }
      if (pts.length > 1) out.push({ kind: name.split(":")[0], wide: S.wide, pts });
    };
    for (const k of [...S.from.keys()]) if (!S.to.has(k)) while (S.from.get(k)?.length) run(k); // (from its ends)
    for (const k of S.from.keys()) while (S.from.get(k)?.length) run(k); // (then the rounds, that have none)
  }
  return out;
}

export function universeMap() {
  const { LOCATIONS } = locationsOf();
  const L = buildSpiral(read("public/meta/universe3d.json"), LOCATIONS), [cx, cz] = L.center;
  const U = 0.1; // (the land: to 0.1 m)
  const land = (pts, tol = 0.15) => pack(thin(pts, tol), U);

  // the shore, where the sand goes under the water: the ground's own heights, a meter apart
  const [bx0, bz0, bx1, bz1] = L.bounds, res = 1, x0 = Math.floor(bx0) - 16, z0 = Math.floor(bz0) - 16;
  const w = Math.ceil((bx1 - x0 + 16) / res) + 1, h = Math.ceil((bz1 - z0 + 16) / res) + 1, f = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) f[j * w + i] = Math.min(3, SEA - Math.max(-6, L.groundAt(x0 + i * res, z0 + j * res)));
  const shore = shapes({ w, h, x0, z0, res, f }, 0, { tol: 0.3, unit: U, least: 60, times: 2 });

  const places = {};
  for (const p of L.places.values()) places[p.id] = [r1(p.x), r1(p.z), deg(p.ry), r1(p.fit), p.spot[0], p.region];

  const districts = L.districts.map((D) => D.id);
  const parts = Object.fromEntries(
    ["palace", ...districts].map((id) => {
      const D = DISTRICTS.find((d) => d.id === id), I = L.islands[id], g = biomeOf(id).ground;
      return [id, { name: D.name, does: D.does, color: D.color, music: D.music, ground: g.top, lip: g.lip, sand: g.sand, heart: L.hearts[id].map(r1), shape: shapes({ ...I, f: I.f }, 0, { tol: 0.35, unit: U, least: 20, times: 1 }) }];
    }),
  );

  const lanes = streets(L.roads).map((s) => ({ ...s, d: land(s.pts, s.kind === "door" ? 0.1 : 0.12) }));
  const roads = { wide: L.flower.lane, lanes: lanes.filter((s) => s.kind !== "door").map((s) => s.d), doors: lanes.filter((s) => s.kind === "door").map((s) => s.d) };

  const arenas = L.arenas.map((a) => {
    const S = ARENA[a.id];
    return { id: a.id, name: S.name, label: S.label, emoji: S.emoji, x: r1(a.x), z: r1(a.z), ry: deg(a.ry), half: [S.ax, S.az, S.rc], stone: S.stone, marble: S.marble, seats: S.seats, gem: S.gem, roof: S.roof ?? null, high: r1(S.storeys.reduce((t, n) => t + n, 0) + S.attic) };
  });
  const portals = L.portals.filter((p) => !p.deck && LINKS.includes(p.href)).map((p) => [r1(p.x), r1(p.z), deg(p.ry ?? 0), p.color ?? "#9ee81f"]);
  const isles = stadiumsOf(L), bridges = bridgesOf(groundOf(L), isles.map((s) => s.id));
  const colosseum = isles.filter((s) => s.id === "colosseum").map((s) => ({ name: s.name, emoji: s.emoji, x: s.at[0], z: s.at[1], r: s.R, ry: deg(s.ry), half: [s.bowl.ax + s.bowl.depth, s.bowl.az + s.bowl.depth], sand: [s.bowl.ax, s.bowl.az] }))[0];

  // Skate Island: its slab, and its bigger pieces' footprints
  const park = PARKS.island, [px0, pz0, px1, pz1] = park.bounds, [ix, iz] = ISLAND_AT;
  const skate = { x: ix, z: iz, box: [px0, pz0, px1, pz1] };

  const track = { name: CIRCUIT.name, wide: CIRCUIT.width, line: pack(thinLoop(trackLine(), 0.8), U), start: polar(CIRCUIT.start, 540).map(r1), apron: apronOf() };
  const course = courseOf();

  // --- the mountains ---
  const sky = read("public/meta/sky.json"), M = mountainsOf(sky), E = edgeOf(...M.center), grid = reliefGrid(M, E, 12);
  grid.fill();
  const G = { w: grid.N, h: grid.N, x0: grid.x0, z0: grid.z0, res: grid.step }, n = grid.N;
  const high = Float32Array.from(grid.H, (v) => (Number.isNaN(v) ? 40 : -v)); // (upside down: `rings` keeps what's under a level)
  const M0 = { unit: 1, times: 2 };
  const bands = LEVELS.map((y) => ({ y, d: shapes({ ...G, f: high }, -y, { ...M0, tol: y < 5 ? 2 : 3.5, least: y < 5 ? 400 : 1500 }) }));
  // how much light each bit of slope gets (from the north-west, as the 3D map's relief), eased over its neighbours
  const lightAt = new Float32Array(n * n).fill(1), hAt = (k, d) => (Number.isNaN(grid.H[k]) ? d : grid.H[k]);
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i, y = grid.H[k];
      if (!(y > 2)) continue;
      const nx = hAt(k - 1, y) - hAt(k + 1, y), nz = hAt(k - n, y) - hAt(k + n, y), ny = 2 * grid.step;
      lightAt[k] = (nx * -0.55 + ny * 0.64 + nz * -0.55) / Math.hypot(nx, ny, nz) / 0.64;
    }
  const eased = blur(blur(lightAt, n), n);
  const shade = [0.86, 0.58, 0.3].map((v) => shapes({ ...G, f: eased }, v, { ...M0, tol: 4, least: 1800 }));
  const glow = shapes({ ...G, f: eased.map((v) => -v) }, -1.16, { ...M0, tol: 4, least: 1800 });
  const only = (want) => Float32Array.from(grid.IN, (v) => (v === want ? -1 : 1));
  const summer = shapes({ ...G, f: blur(only(2), n) }, 0, { ...M0, tol: 4, least: 4000 });
  const areas = new Map(M.areas.map((A) => [A.id, A]));
  const trails = M.areas.flatMap((A) => A.trails.map((T) => ({ area: A.id, kind: T.kind, color: T.kindInfo.color, wide: Math.round(T.w), line: pack(thin(T.line.map(([a, d]) => A.toWorld(a, d)), 2), 1) })));
  const lifts = M.lifts.map((l) => { const A = areas.get(l.area), a = A.toWorld(...l.base), b = A.toWorld(...l.top); return [...a, ...b].map(Math.round).concat(l.color); });
  const lodges = [M.plaza.lodge, ...M.lodges].map((l) => [Math.round(l.x), Math.round(l.z)]);
  const port = skyPortOf(L, M.plaza.gondola);
  const gondolas = GONDOLAS.map((g) => {
    const A = areas.get(g.area), [x, z] = at(A.spots.gondola), dx = x - port.x, dz = z - port.z, l = Math.hypot(dx, dz);
    return { name: g.name, color: g.color, a: [r1(port.x + (dx / l) * port.bayR), r1(port.z + (dz / l) * port.bayR)], b: [r1(x), r1(z)] };
  });
  const peaks = findPeaks(grid, M).map((p) => [Math.round(p.x), Math.round(p.z), p.h]);
  const resorts = M.areas.map((A) => {
    const [x, z] = A.toWorld((A.spec.a0 + A.spec.a1) / 2, A.spec.ridge * 0.55), [px, pz] = at(A.spots.arrive);
    return { id: A.id, name: A.name, blurb: A.blurb, summer: Boolean(A.spec.summer), x: Math.round(x), z: Math.round(z), foot: [Math.round(px), Math.round(pz)] };
  });
  // the forest: one drawn tree for each patch of real ones, on the ground the trails leave
  const wood = new Map(), PATCH = 34;
  for (const t of M.trees()) {
    const x = t.x ?? t[0], z = t.z ?? t[2] ?? t[1], k = `${Math.floor(x / PATCH)},${Math.floor(z / PATCH)}`;
    if (!wood.has(k)) wood.set(k, [0, 0, 0]);
    const q = wood.get(k);
    q[0] += x, q[1] += z, q[2]++;
  }
  const trees = [...wood.values()].filter((q) => q[2] > 2).map((q) => [Math.round(q[0] / q[2]), Math.round(q[1] / q[2])]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  const S = spireOf(cx, cz), q = M.quad, [lx, lz] = [S.center[0] + S.n[0] * (SPIRE.face.d0 + SPIRE.lz.out), S.center[1] + S.n[1] * (SPIRE.face.d0 + SPIRE.lz.out)];
  return {
    about: "Generated by game/tools/universe-map.mjs from the 3D world's own layout: where everything in Sendy Universe stands, for the 2D map (js/engine/art/universe.js). Metres, x east, z south; a line is one flat list of whole units (land 0.1 m, mountains 1 m): its first point, then the way to each next one.",
    center: [cx, cz],
    edge: E.pts.map((p) => p.map(Math.round)),
    palace: { r: L.palace.r, rb: L.palace.rb, ring: 46.6, deck: L.palace.deck.r, spire: L.palace.spire, tiers: L.palace.tiers },
    places,
    parts,
    shore,
    roads,
    crossings: L.flower.circles.map((c) => [r1(c.x), r1(c.z)]),
    arenas,
    portals,
    colosseum,
    bridges: bridges.map((b) => [r1(b.ax), r1(b.az), r1(b.bx), r1(b.bz), b.width]),
    skate,
    track,
    course,
    mountains: { grow: Math.round(grid.R), bands, shade, glow, summer, trails, lifts, lodges, gondolas, peaks, resorts, trees },
    spire: { name: SPIRE.name, x: Math.round(S.center[0]), z: Math.round(S.center[1]), r: Math.round(S.rMax), high: SPIRE.top, face: deg(Math.atan2(S.n[0], S.n[1])), zone: [Math.round(lx), Math.round(lz), SPIRE.lz.r] },
    moon: { p: sky.moon.p, r: sky.moon.r, orbit: sky.moon.orbit },
    quad: { name: QUAD.name, x: Math.round(q.center[0]), z: Math.round(q.center[1]), corners: q.corners.map((p) => p.map(Math.round)) },
  };
}
const at = (p) => (Array.isArray(p) ? p : [p.x, p.z]);
const LINKS = ["/golf", "/colosseum"]; // (the portals anyone may use; the rest are the owner's until their lands open)
const LEVELS = [0.4, 40, 90, 150, 220, 300, 390, 490];
/** A square grid's field with each point eased into its eight neighbours. */
function blur(f, n) {
  const g = Float32Array.from(f);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += f[(j + b) * n + i + a]; g[j * n + i] = s / 9; }
  return g;
}
function trackLine() {
  return Array.from({ length: TRACK.N }, (_, i) => [TRACK.X[i], TRACK.Z[i]]);
}
/** The garage's apron, off the main straight's outside: its four corners. */
function apronOf() {
  const { from, to, depth } = CIRCUIT.apron, half = CIRCUIT.width / 2, r = (b) => (540 * Math.cos((22.5 * Math.PI) / 180)) / Math.cos(((b - 137.5) * Math.PI) / 180);
  const m = ((137.5 * Math.PI) / 180), ox = Math.sin(m), oz = -Math.cos(m), a = polar(from, r(from)), b = polar(to, r(to));
  return [[a, half], [b, half], [b, half + depth], [a, half + depth]].map(([p, o]) => [r1(p[0] + ox * o), r1(p[1] + oz * o)]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const text = `${JSON.stringify(universeMap())}\n`;
  if (process.argv.includes("--check")) {
    let old = "";
    try { old = readFileSync(OUT, "utf8"); } catch {}
    if (old !== text) {
      console.error("public/meta/universe-map.json is out of date: run node game/tools/universe-map.mjs");
      process.exit(1);
    }
    console.log("universe-map.json is up to date");
  } else {
    writeFileSync(OUT, text);
    console.log(`wrote public/meta/universe-map.json (${Math.round(text.length / 1024)} KB)`);
  }
}
