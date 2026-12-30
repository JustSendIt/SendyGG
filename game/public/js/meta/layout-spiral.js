// Sendy Universe's base world (worlds.js): the Crystal Palace of High Ascension in the middle of the Flower of Life, and
// every building on a point of the figure, in eight districts. Pure maths, like layout.js, and it hands back the same
// object as buildLayout (places, roads, islands, bridges, launchpad, arrivals, portals, hearts, regions, field,
// islandAt, regionAt...), so everything that reads a layout runs on it unchanged. Its own extras: `palace`,
// `districts`, `flower`, `kind: "spiral"` (the name it had when the world was a golden-angle sunflower: kept, so
// nothing that asks which world this is has to change).
//
// The owner, 2026-12-08: "Reposition everything on the core crystal palace island based on the sacred geometry of the
// flower of life." The figure: 19 equal circles of radius R whose centres stand on a triangular lattice R apart (one
// in the middle, the Seed of Life's six round it, twelve round those), inside one great circle of 3R. Every crossing
// of circles is a point of the lattice; between two neighbouring points lies a petal (the lens their two circles' arcs
// make), between three a hollow (the curved triangle). The palace stands in the middle circle, as big as it was.
// The owner, 2026-12-10: "Make all of the buildings at intersections of the flower of life and make the road go around
// the buildings so all roads are continuous around the map and make sure the roads are lead the front of each building
// and make the front of each building facing the crystal palace center point. Any extra buildings that do not fill
// intersection on the flower of life put at the center of empty spaces starting with the spaces closest to the crystal
// palace." So a building stands on every one of the 30 crossings, the rest in the middles of the petals and hollows
// nearest the palace, every one facing its centre. The streets are the whole figure: a lane along both sides of every
// petal and round the great circle inside the shore, running into a ring round each crossing's building, bending clear
// of the ones in the petals and hollows; one ring round the palace, one inside it round its promenade, joined by six
// straight gate paths; and from the nearest of them a path up to every front door. A district is a group of
// neighbouring points. The land is the flower: the great circle round its 19, a beach all round.
import { RES, fillHoles, hash01, segDist, smin } from "./layout.js";
import { stairPath } from "./palace-stair.js";
import { DISTRICTS } from "./worlds.js";
import { kitWordOf } from "../routes.js";
import { atOnce } from "../engine/breath.js";

const D2R = Math.PI / 180;
const S3 = Math.sqrt(3);
const SMOOTH = 9; // smooth-minimum blend (m), as the islands'
const REACH = 40; // how far from its land a field is measured truly (beyond: just "sea")
const SPOT_IN = 18; // a building's spot: this far inside the flower's edge (its ground, its door, the beach past it)
const SPOT_OFF = 22; // ... and this far off what stands past the land
const MIN_FIT = 8; // the smallest a building is made to fit by the shore (m, half its width)
const SHORE_OFF = 12; // the land's flat edge: this far off what stands past it (the beach runs on 9 m into the sea)
const deg = (a) => ((a % 360) + 360) % 360;
// The Ascension Deck's portals out to worlds of their own, each in its world's colour: the World Kit's showcase worlds
// (no portal anywhere in Sendy Universe goes to the Playground, the owner, 2026-12-07: "take out any portals to the
// playground world from the main Sendy universe"; @send goes there from the launch pad) (routes.js kitWordOf,
// public/meta/kit/<slug>.json; the owner, 2026-12-06: "Create portals to RobinHood and Arbitrum Worlds from the top of
// the crystal palace where the other portals are."): Robinhood's green, Arbitrum's blue
const DECK_WORLDS = [
  { id: "robinhood", href: `/${kitWordOf("robinhood")}`, label: "Robinhood World", color: "#00c805" },
  { id: "arbitrum", href: `/${kitWordOf("arbitrum")}`, label: "Arbitrum World", color: "#28a0f0" },
];
// Where you arrive on the Deck faces (a bearing, °): north-west, the gap between two portals furthest from the Sky
// Gondolas' six lines (their bays just past the rail: ski/resort.js; the portals turn with the districts, and since
// 2026-12-13 the west gap sits on the Comet Cruiser's), the Grand Stair's gate (palace-stair.js, 55–65°) and the
// Descend beacon (north)
const ARRIVE = 305;

/**
 * The Flower of Life round (cx, cz): its lattice (every point within the great circle, 3R), its 19 circles, its petals
 * (every two neighbouring points: the heart halfway between them) and its hollows (the curved triangles between three
 * neighbours: their middles). A point's name says which ring it's on and its bearing (° clockwise from north, -z):
 * o (the middle), r (the six round it), s (the six between those, √3 R out), c (the six beyond them, 2R), x (where two
 * outer circles cross on the shore, √7 R), g (on the great circle).
 */
export function flowerFigure({ cx, cz, R, turn = 0 }) {
  const T = turn * D2R, ct = Math.cos(T), st = Math.sin(T);
  const bearingOf = (x, z) => deg(Math.atan2(x - cx, -(z - cz)) / D2R);
  const pt = (u, v) => [cx + R * (u * ct - v * st), cz + R * (u * st + v * ct)];
  const lattice = [], byIJ = new Map();
  for (let j = -4; j <= 4; j++)
    for (let i = -5; i <= 5; i++) {
      const u = i + j / 2, v = (j * S3) / 2, d = Math.hypot(u, v);
      if (d > 3.01) continue;
      const [x, z] = pt(u, v), b = bearingOf(x, z);
      const ring = d < 0.5 ? "o" : d < 1.01 ? "r" : d < 1.8 ? "s" : d < 2.01 ? "c" : d < 2.7 ? "x" : "g";
      const p = { i, j, u, v, d, x, z, b, name: ring === "o" ? "o" : ring + (Math.round(b) % 360) };
      lattice.push(p);
      byIJ.set(`${i},${j}`, p);
    }
  const circles = lattice.filter((p) => p.d < 2.01);
  // the points past those whose circles reach into the flower: their arcs inside it are the other sides of its outermost
  // petals (the 19 circles alone leave each of those half drawn)
  const outer = [];
  for (let j = -5; j <= 5; j++)
    for (let i = -7; i <= 7; i++) {
      const u = i + j / 2, v = (j * S3) / 2, d = Math.hypot(u, v);
      if (d < 2.01 || d > 3.99) continue;
      const [x, z] = pt(u, v);
      outer.push({ u, v, d, x, z, name: `past${Math.round(bearingOf(x, z)) % 360}` });
    }
  const petals = [];
  for (let a = 0; a < lattice.length; a++)
    for (let b = a + 1; b < lattice.length; b++) {
      const p = lattice[a], q = lattice[b];
      if (Math.abs(Math.hypot(p.u - q.u, p.v - q.v) - 1) > 1e-6) continue;
      const [x, z] = pt((p.u + q.u) / 2, (p.v + q.v) / 2);
      petals.push({ a: p, b: q, x, z });
    }
  const hollows = [];
  for (const p of lattice)
    for (const tri of [[[1, 0], [0, 1]], [[1, 0], [1, -1]]]) {
      const q = byIJ.get(`${p.i + tri[0][0]},${p.j + tri[0][1]}`), s = byIJ.get(`${p.i + tri[1][0]},${p.j + tri[1][1]}`);
      if (q && s) hollows.push({ x: (p.x + q.x + s.x) / 3, z: (p.z + q.z + s.z) / 3, of: [p, q, s] });
    }
  // every point by its name: a crossing's (above); a petal's or hollow's, the rings of the points round it (or, rr, rs,
  // rc, sc …; orr, rrs, rsc, scx …) and its bearing: "rr60" the petal between r30 and r90, "rrs60" the hollow past it
  const ORDER = "orscxg";
  const points = new Map(lattice.map((p) => [p.name, { name: p.name, kind: "crossing", ring: p.name[0], x: p.x, z: p.z }]));
  const nameOf = (of, x, z) => of.map((p) => p.name[0]).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join("") + (Math.round(bearingOf(x, z)) % 360);
  for (const q of petals) (q.name = nameOf([q.a, q.b], q.x, q.z)), points.set(q.name, { name: q.name, kind: "petal", ring: q.name.replace(/\d+$/, ""), x: q.x, z: q.z });
  for (const h of hollows) (h.name = nameOf(h.of, h.x, h.z)), points.set(h.name, { name: h.name, kind: "hollow", ring: h.name.replace(/\d+$/, ""), x: h.x, z: h.z });
  /** How far (x, z) is inside the flower (the union of its 19 circles; < 0 outside). */
  const inside = (x, z) => {
    let m = -Infinity;
    for (const c of circles) m = Math.max(m, R - Math.hypot(x - c.x, z - c.z));
    return m;
  };
  /** How far (x, z) is from the nearest arc of the figure (m). */
  const toArc = (x, z) => {
    let m = Infinity;
    for (const c of circles) m = Math.min(m, Math.abs(Math.hypot(x - c.x, z - c.z) - R));
    return m;
  };
  return { R, turn, center: [cx, cz], lattice, circles, outer, petals, hollows, points, inside, toArc, bearingOf };
}

/**
 * Builds Sendy Universe's layout.
 * @param json      public/meta/universe3d.json
 * @param locations LOCATIONS (engine/locations.js)
 */
export const buildSpiral = (json, locations) => atOnce(spiralSteps(json, locations));
/** The same a step at a time (engine/breath.js inSteps()): the page builds it under its loading screen. */
export function* spiralSteps(json, locations) {
  const [cx, cz] = json.center;
  const at = (b, r) => [cx + Math.sin(b * D2R) * r, cz - Math.cos(b * D2R) * r];
  const bearingOf = (x, z) => deg(Math.atan2(x - cx, -(z - cz)) / D2R);
  const P = json.palace;
  const gap = json.gap ?? 6;
  const rb = P.r + gap / 2; // the palace's disc: its own ground, inside the middle circle
  const fitMax = json.fit ?? 10.5;
  const DIST = Object.fromEntries(DISTRICTS.map((d) => [d.id, d]));
  const FL = { R: 105, turn: 0, lane: 4.6, ring: 22, fits: {}, ...(json.flower ?? {}) };
  const fig = flowerFigure({ cx, cz, R: FL.R, turn: FL.turn });
  const BEACH = { in: 1.5, out: 3, wide: 9, deep: 2.75, ...(json.beach ?? {}) };

  // --- what stands past the land: never built on ---------------------------------------------------------------------
  // K/O: the jet ski course, the water its dock keeps open
  const K = json.keepOut ?? {}, O = json.landOut ?? {};
  const boxDist = ([x0, z0, x1, z1], x, z) => Math.sqrt(Math.max(x0 - x, 0, x - x1) ** 2 + Math.max(z0 - z, 0, z - z1) ** 2);
  /** How far (x, z) is from what stands past the land (m): K's circles, boxes and lines. */
  const keepDistOf = (K) => {
    const far = (x, z) => {
      let d = Infinity;
      for (const [kx, kz, R] of K.circles ?? []) d = Math.min(d, Math.sqrt((x - kx) ** 2 + (z - kz) ** 2) - R);
      for (const b of K.boxes ?? []) d = Math.min(d, boxDist(b, x, z));
      for (const [ax, az, bx, bz, r] of K.lines ?? []) d = Math.min(d, segDist(x, z, ax, az, bx, bz) - r);
      return d;
    };
    // (the box round all of it: [x0, z0, x1, z1])
    const all = [...(K.circles ?? []).map(([x, z, R]) => [x - R, z - R, x + R, z + R]), ...(K.boxes ?? []), ...(K.lines ?? []).map(([ax, az, bx, bz, r]) => [Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r])];
    far.box = [0, 1, 2, 3].map((n) => (n < 2 ? Math.min : Math.max)(...all.map((b) => b[n])));
    return far;
  };
  /** How far (x, z) is from the water kept open by the land (the jet ski course's dock, its skis moored along it). */
  const outByOf = (O) => (x, z) => {
    let d = Infinity;
    for (const b of O.boxes ?? []) d = Math.min(d, boxDist(b, x, z));
    return d;
  };

  // --- the land: the flower, cut back from what stands past it ------------------------------------------------------
  // The great circle round the flower, filled (the owner, 2026-12-09: "complete the flower of life map so no spot is left
  // without land"): its shore one round edge 3R out, cut back only by K and O.
  const half = 3 * FL.R + REACH;
  const gx0 = Math.floor(cx - half), gz0 = Math.floor(cz - half);
  const gw = Math.round((2 * half) / RES) + 1, gh = gw;
  const landOf = function* (kd, ob, oc) {
    const land = new Float32Array(gw * gh).fill(1e9);
    const stamp = (bx0, bz0, bx1, bz1, dist) => {
      const i0 = Math.max(0, Math.floor((bx0 - REACH - gx0) / RES)), i1 = Math.min(gw - 1, Math.ceil((bx1 + REACH - gx0) / RES));
      const j0 = Math.max(0, Math.floor((bz0 - REACH - gz0) / RES)), j1 = Math.min(gh - 1, Math.ceil((bz1 + REACH - gz0) / RES));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const k = j * gw + i;
          land[k] = smin(land[k], dist(gx0 + i * RES, gz0 + j * RES), SMOOTH);
        }
    };
    stamp(cx - 3 * FL.R, cz - 3 * FL.R, cx + 3 * FL.R, cz + 3 * FL.R, (x, z) => Math.hypot(x - cx, z - cz) - 3 * FL.R);
    const seed = hash01("continent") * 100;
    // (what stands past the land counts within SHORE_OFF + REACH of it: asked only in the box round all of it)
    const [bx0, bz0, bx1, bz1] = kd.box.map((v, n) => (n < 2 ? v - SHORE_OFF - REACH - 1 : v + SHORE_OFF + REACH + 1));
    for (let j = 0; j < gh; j++) {
      const z = gz0 + j * RES, zs = 1.4 * Math.sin(0.061 * z), zc = Math.cos(0.081 * z - seed * 0.7), here = z >= bz0 && z <= bz1;
      for (let i = 0; i < gw; i++) {
        const x = gx0 + i * RES, k = j * gw + i;
        land[k] = Math.min(land[k], REACH) + 0.9 * Math.sin(0.093 * x + seed + zs) * zc;
        const d = here && x >= bx0 && x <= bx1 ? kd(x, z) : Infinity;
        if (d < SHORE_OFF + REACH) land[k] = Math.max(land[k], SHORE_OFF - d);
        if (oc && land[k] < (oc.clear ?? 10)) land[k] = Math.max(land[k], (oc.clear ?? 10) - ob(x, z));
      }
      if (j % 100 === 99) yield;
    }
    fillHoles(land, gw, gh);
    yield;
    // (a pond left inside, or a hollow in the ground the sand would dip into, the sea nowhere near: level ground)
    const seen = new Uint8Array(gw * gh), stack = [];
    for (let i = 0; i < gw; i++) stack.push(i, (gh - 1) * gw + i);
    for (let j = 0; j < gh; j++) stack.push(j * gw, j * gw + gw - 1);
    while (stack.length) {
      const k = stack.pop();
      if (seen[k] || land[k] <= -BEACH.in - 0.5) continue;
      seen[k] = 1;
      const i = k % gw;
      if (i > 0) stack.push(k - 1);
      if (i < gw - 1) stack.push(k + 1);
      if (k >= gw) stack.push(k - gw);
      if (k < gw * (gh - 1)) stack.push(k + gw);
    }
    for (let k = 0; k < land.length; k++) if (!seen[k] && land[k] > -BEACH.in - 0.5) land[k] = -BEACH.in - 1.5;
    return land;
  };
  const land = yield* landOf(keepDistOf(K), outByOf(O), O.boxes ? O : null);
  yield;
  const sample = (f) => (x, z) => {
    const fx = (x - gx0) / RES, fz = (z - gz0) / RES;
    if (fx < 0 || fz < 0 || fx >= gw - 1 || fz >= gh - 1) return 99;
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * gw + i;
    const p = f[k] + (f[k + 1] - f[k]) * tx;
    return p + (f[k + gw] + (f[k + gw + 1] - f[k + gw]) * tx - p) * tz;
  };
  /** The land's field at (x, z): m from its shore (< 0 on it), REACH and more out at sea. */
  const landAt = sample(land);

  // --- the spots, and the districts: each place on the point of the figure universe3d.json gives it (`points`, in the
  // order of its `places`): a crossing at full size, a petal or a hollow as big as the lanes round it allow (FL.fits)
  const room = (x, z) => -landAt(x, z) - BEACH.in - 1.7;
  const spotOf = (name) => {
    const q = fig.points.get(name);
    if (!q) throw new Error(`layout-spiral: no point ${name} on the flower`);
    return { ...q, r: Math.hypot(q.x - cx, q.z - cz), b: bearingOf(q.x, q.z), ry: Math.atan2(cx - q.x, cz - q.z), fit: Math.min(fitMax, q.kind === "crossing" ? fitMax : FL.fits[q.ring] ?? 9, room(q.x, q.z)) };
  };
  const districts = json.districts.map((d) => {
    if (d.points?.length !== d.places.length) throw new Error(`layout-spiral: ${d.id} has ${d.points?.length ?? 0} points for ${d.places.length} places`);
    const own = d.places.map((id, i) => ({ ...spotOf(d.points[i]), id, region: d.id }));
    const sx = own.reduce((t, s) => t + Math.sin(s.b * D2R), 0), sz = own.reduce((t, s) => t + Math.cos(s.b * D2R), 0);
    // its gateway's crossing: the one of its own nearest the palace (an inner one, if it has it: a straight path in)
    const gate = own.filter((s) => s.kind === "crossing").sort((p, q) => p.r - q.r || p.b - q.b)[0];
    return { ...DIST[d.id], id: d.id, spec: d, spots: own, mid: deg(Math.atan2(sx, sz) / D2R), gate };
  });
  // each district's share of the bearings round the palace (the jet skis' moorings, the map), halfway to its neighbours'
  {
    const round = [...districts].sort((p, q) => p.mid - q.mid);
    round.forEach((D, i) => {
      const prev = round[(i + round.length - 1) % round.length], next = round[(i + 1) % round.length];
      const back = deg(D.mid - prev.mid) / 2;
      D.a0 = deg(D.mid - back);
      D.w = back + deg(next.mid - D.mid) / 2;
    });
  }

  // --- places ---------------------------------------------------------------------------------------------------
  const places = new Map();
  const put = (id, region, x, z, extra = {}) => {
    const L = locations[id];
    if (!L) return null;
    const p = { id, name: L.name, region, x, z, ry: 0, fit: fitMax, grow: json.grow ?? 1, scale2d: 1, ...extra };
    places.set(id, p);
    return p;
  };
  // the palace's own, in the hollows of its own circle, their doors onto its promenade
  for (const [id, name] of Object.entries(P.places ?? {})) {
    const q = spotOf(name);
    put(id, P.id, q.x, q.z, { spot: q.kind, point: name, ry: q.ry, fit: Math.min(fitMax, P.fit ?? 8.5), palace: true });
  }
  for (const D of districts) for (const s of D.spots) put(s.id, D.id, s.x, s.z, { spot: s.kind, point: s.name, ry: s.ry, fit: s.fit });
  const list = [...places.values()];
  for (const p of list) {
    let near = Infinity;
    for (const q of list) if (q !== p) near = Math.min(near, Math.hypot(q.x - p.x, q.z - p.z));
    p.fit = Math.max(5, Math.min(p.fit, near / 2 - 3.5));
    p.door = { x: p.x + Math.sin(p.ry) * p.fit, z: p.z + Math.cos(p.ry) * p.fit };
    p.front = { x: p.x + Math.sin(p.ry) * (p.fit + 2.6), z: p.z + Math.cos(p.ry) * (p.fit + 2.6), ry: p.ry };
  }

  // --- whose ground: the palace's disc, and round it the district of the nearest building -----------------------------
  const regionIds = [P.id, ...districts.map((D) => D.id)];
  const sites = districts.flatMap((D) => D.spots.map((s) => ({ x: s.x, z: s.z, region: D.id })));
  const SITES = {};
  for (const s of sites) (SITES[s.region] ??= []).push(s);
  const B = 60, bucket = new Map(), BK = (i, j) => (i + 512) * 1024 + j + 512;
  for (const s of sites) {
    const k = BK(Math.floor(s.x / B), Math.floor(s.z / B));
    if (!bucket.has(k)) bucket.set(k, []);
    bucket.get(k).push(s);
  }
  // (the sites in the 3×3 cells round one, kept: every square metre of the world asks, one beside the other)
  const hoods = new Map();
  let lastKey = NaN, last = null;
  const hood = (i, j) => {
    const key = BK(i, j);
    if (key === lastKey) return last;
    let some = hoods.get(key);
    if (!some) {
      some = [];
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) some.push(...(bucket.get(BK(i + di, j + dj)) ?? []));
      hoods.set(key, some);
    }
    return (lastKey = key), (last = some);
  };
  /** The site nearest (x, z) that passes `ok` (all of them when none near passes). */
  const nearSite = (x, z, ok = null) => {
    let best = null, bd = Infinity;
    const some = hood(Math.floor(x / B), Math.floor(z / B));
    for (let n = 0; n < some.length; n++) {
      const s = some[n];
      if (ok && !ok(s)) continue;
      const d = (x - s.x) ** 2 + (z - s.z) ** 2;
      if (d < bd) (bd = d), (best = s);
    }
    if (best && bd <= B * B) return best; // (nothing outside the 3×3 cells round it is nearer than B)
    for (const s of sites) {
      if (ok && !ok(s)) continue;
      const d = (x - s.x) ** 2 + (z - s.z) ** 2;
      if (d < bd) (bd = d), (best = s);
    }
    return best;
  };
  /** Whose ground (x, z) is: the palace's within rb of its middle, else the district of the nearest site. */
  const regionAt = (x, z) => ((x - cx) ** 2 + (z - cz) ** 2 <= rb * rb ? P.id : nearSite(x, z).region);
  // Every square metre of the land asks for its nearest sites: a tile of them at a time (TILE m, inside one cell), only those
  // of the list that are the nearest somewhere on it, in the list's order.
  const TILE = 10;
  const nearOn = (list, x0, z0, x1, z1) => {
    let reach = Infinity;
    for (const s of list) reach = Math.min(reach, Math.max(s.x - x0, x1 - s.x) ** 2 + Math.max(s.z - z0, z1 - s.z) ** 2);
    return list.filter((s) => Math.max(x0 - s.x, 0, s.x - x1) ** 2 + Math.max(z0 - s.z, 0, s.z - z1) ** 2 <= reach + 1e-6);
  };
  /** tile(i0, j0, i1, j1) for each tile of a w × h grid of points from (x0, z0), RES apart: its points' columns and rows. */
  const eachTile = (x0, z0, w, h, tile) => {
    const next = (from, i, n) => Math.min(n, Math.max(i + 1, Math.ceil(((Math.floor((from + i * RES) / TILE) + 1) * TILE - from) / RES)));
    for (let j0 = 0, j1; j0 < h; j0 = j1) {
      j1 = next(z0, j0, h);
      for (let i0 = 0, i1; i0 < w; i0 = i1) tile(i0, j0, (i1 = next(x0, i0, w)), j1);
    }
  };
  /**
   * How far each point of a w × h grid from (x0, z0) is outside region r's part of the land (m; negative inside): past the
   * palace's disc, and over the line halfway between r's nearest site and the nearest site of another district's.
   * Not told where `land` (the land's field on the same points) is past 30: nobody asks there.
   */
  const cutGrid = (r, x0, z0, w, h, land = null) => {
    const own = SITES[r] ?? [], out = new Float64Array(w * h);
    eachTile(x0, z0, w, h, (i0, j0, i1, j1) => {
      const ax = x0 + i0 * RES, az = z0 + j0 * RES, bx = x0 + (i1 - 1) * RES, bz = z0 + (j1 - 1) * RES;
      let mine = null, some = null, all = null, a0 = null, o0 = null, apart = 0;
      for (let j = j0; j < j1; j++)
        for (let i = i0; i < i1; i++) {
          const k = j * w + i;
          if (land && land[k] > 30) continue;
          const x = x0 + i * RES, z = z0 + j * RES, d = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2);
          if (r === P.id) {
            out[k] = d - rb;
            continue;
          }
          if (!mine) (mine = nearOn(own, ax, az, bx, bz)), (some = nearOn(hood(Math.floor(ax / B), Math.floor(az / B)).filter((s) => s.region !== r), ax, az, bx, bz));
          let a = null, da = Infinity, o = null, dO = Infinity;
          for (let n = 0; n < mine.length; n++) {
            const s = mine[n], q = (x - s.x) ** 2 + (z - s.z) ** 2;
            if (q < da) (da = q), (a = s);
          }
          if (!a) {
            out[k] = Infinity;
            continue;
          }
          // the nearest of another district's: in the 3×3 cells round it, or (none there within B) anywhere
          for (let n = 0; n < some.length; n++) {
            const s = some[n], q = (x - s.x) ** 2 + (z - s.z) ** 2;
            if (q < dO) (dO = q), (o = s);
          }
          if (!o || dO > B * B) {
            all ??= nearOn(sites.filter((s) => s.region !== r), ax, az, bx, bz);
            for (let n = 0; n < all.length; n++) {
              const s = all[n], q = (x - s.x) ** 2 + (z - s.z) ** 2;
              if (q < dO) (dO = q), (o = s);
            }
          }
          if (o && (a !== a0 || o !== o0)) (a0 = a), (o0 = o), (apart = 2 * Math.hypot(a.x - o.x, a.z - o.z));
          out[k] = Math.max(rb - d, o ? (da - dO) / apart : -Infinity);
        }
    });
    return out;
  };

  // --- its parts: the palace's disc and the districts' ground ---------------------------------------------------------
  // each part's grid: round its own ground and 24 m of the sea past it, as the islands' were
  const box = Object.fromEntries(regionIds.map((r) => [r, [Infinity, Infinity, -Infinity, -Infinity]]));
  eachTile(gx0, gz0, gw, gh, (i0, j0, i1, j1) => {
    // (a tile wholly inside a part's box, with one part's ground on it, can't widen it: the sites are asked only near the boxes' edges)
    const ax = gx0 + i0 * RES, az = gz0 + j0 * RES, bx = gx0 + (i1 - 1) * RES, bz = gz0 + (j1 - 1) * RES;
    const can = [...new Set(nearOn(sites, ax, az, bx, bz).map((s) => s.region))], disc = Math.max(ax - cx, 0, cx - bx) ** 2 + Math.max(az - cz, 0, cz - bz) ** 2 <= rb * rb;
    if (disc) can.push(P.id);
    if (can.every((r) => ax >= box[r][0] && az >= box[r][1] && bx <= box[r][2] && bz <= box[r][3])) return;
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        if (land[j * gw + i] > 24) continue;
        const x = gx0 + i * RES, z = gz0 + j * RES, b = box[can.length === 1 ? can[0] : regionAt(x, z)];
        if (x < b[0]) b[0] = x;
        if (z < b[1]) b[1] = z;
        if (x > b[2]) b[2] = x;
        if (z > b[3]) b[3] = z;
      }
  });
  const islands = {};
  for (const r of regionIds) {
    yield;
    const b = box[r];
    const x0 = Math.max(gx0, b[0] - 4), z0 = Math.max(gz0, b[1] - 4), x1 = Math.min(gx0 + (gw - 1) * RES, b[2] + 4), z1 = Math.min(gz0 + (gh - 1) * RES, b[3] + 4);
    const w = Math.round((x1 - x0) / RES) + 1, h = Math.round((z1 - z0) / RES) + 1, di = Math.round((x0 - gx0) / RES), dj = Math.round((z0 - gz0) / RES);
    const f = new Float32Array(w * h);
    for (let j = 0; j < h; j++) f.set(land.subarray((j + dj) * gw + di, (j + dj) * gw + di + w), j * w);
    const cut = cutGrid(r, x0, z0, w, h, f);
    for (let k = 0; k < f.length; k++) if (!(f[k] > 30)) f[k] = Math.max(f[k], cut[k] - BEACH.in);
    islands[r] = { region: r, x0, z0, w, h, res: RES, f, di, dj };
  }

  const field = (r, x, z) => {
    const g = islands[r];
    if (!g) return 1e9;
    const fx = (x - g.x0) / g.res, fz = (z - g.z0) / g.res;
    if (fx < 0 || fz < 0 || fx >= g.w - 1 || fz >= g.h - 1) return 99;
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * g.w + i;
    const p = g.f[k] + (g.f[k + 1] - g.f[k]) * tx;
    const q = g.f[k + g.w] + (g.f[k + g.w + 1] - g.f[k + g.w]) * tx;
    return p + (q - p) * tz;
  };
  const islandAt = (x, z) => {
    const r = regionAt(x, z);
    return field(r, x, z) < 0 ? r : null;
  };
  // (no bridges: nothing between the districts to cross)
  const bridges = [];

  // --- the palace, its forecourt, the Ascension Deck (home: where you arrive) ------------------------------------------
  // The owner, 2026-12-06: "make the portals at the top of the crystal palace all different colors based on what
  // they are at the main crystal palace warp and remove that warp and portals and have new new spawn warp spawn spot
  // be the top of the tower. Also make sure all the portals are evenly spaced from each other." No Launchpad at the
  // palace's foot any more (`pad: false`: nothing drawn there, no rings): `launchpad` keeps its spot as the forecourt
  // before the front door (the Ascension Lift faces it, the arrival "palace" is on it, what kept clear of the pad keeps
  // clear of it), and its `spawn` is home, on the Deck.
  const [lpx, lpz] = at(P.launchpad.at, P.launchpad.d);
  const deck = { x: cx, z: cz, y: P.deck.y, r: P.deck.r };
  const launchpad = { region: P.id, x: lpx, z: lpz, r: P.launchpad.radius ?? 11, rings: [], pad: false, name: "the Ascension Deck" };
  // the palace's Grand Stair (palace-stair.js): its foot stands on level ground
  const palace = { id: P.id, x: cx, z: cz, r: P.r, rb, tiers: P.tiers, deck, spire: P.spire };
  palace.stair = stairPath(palace);

  // --- the streets -------------------------------------------------------------------------------------------------------
  // The owner, 2026-12-10: "make the road go around the buildings so all roads are continuous around the map and make
  // sure the roads are lead the front of each building"; and, that night, "make sure the roads complete the full flower
  // of life around the whole map". The whole figure: every arc of every one of the 19 circles, the arcs of the circles
  // past them that close its outermost petals, so every petal is whole, the middle's six in to the palace's promenade,
  // and the great circle round it all, just inside the shore; a ring round each crossing's building, the palace and its
  // promenade; the gate paths between those; a path up to every front door. All one net: nothing stops short but at a
  // door (meta/test/universe.test.mjs walks it).
  const roads = Object.fromEntries(regionIds.map((r) => [r, []]));
  const laneR = FL.lane / 2;
  const lay = (ax, az, bx, bz, name) => roads[regionAt((ax + bx) / 2, (az + bz) / 2)].push([ax, az, bx, bz, name, name, FL.lane]);
  /** How far (x, z) is from the nearest building's footprint (its fit's box, as world.js sizes it at most). */
  const WALL = 1.2;
  const boxOff = (p, x, z) => {
    const dx = x - p.x, dz = z - p.z, s = Math.sin(p.ry), c = Math.cos(p.ry), h = p.fit + WALL;
    const u = dx * c - dz * s, v = dx * s + dz * c, ou = Math.max(0, Math.abs(u) - h), ov = Math.max(0, Math.abs(v) - h);
    return { d: Math.hypot(ou, ov), u, v, ou, ov, s, c, h };
  };
  const offPlaces = (x, z) => {
    let d = Infinity;
    for (const p of list) if ((x - p.x) ** 2 + (z - p.z) ** 2 < 40 * 40) d = Math.min(d, boxOff(p, x, z).d);
    return d;
  };
  const PRING = P.ring ?? rb + laneR + 1.1, PROM = P.promenade ?? 46.6; // the palace's rings (m from its middle): round its disc, round its promenade
  const rounds = list.filter((p) => p.spot === "crossing").map((p) => ({ x: p.x, z: p.z, r: FL.ring, id: p.id }));
  // the great circle's road: as far out as the land's flat goes all the way round, a lane's half width and 2 m to spare
  let GREAT = 3 * FL.R;
  for (let k = 0; k < 720; k++)
    while (GREAT > rb) {
      const [x, z] = at(k / 2, GREAT);
      if (landAt(x, z) < -(BEACH.in + laneR + 2)) break;
      GREAT -= 0.25;
    }
  // (the figure's own great circle is the shore itself, 3R out: its last 45 m ease in to the road's, so that the outermost
  // circles touch it where they should)
  const EDGE = 45;
  const onLand = (x, z) => {
    const r = Math.hypot(x - cx, z - cz), t = (r - (3 * FL.R - EDGE)) / EDGE;
    if (t <= 0) return [x, z];
    const k = (r - (3 * FL.R - GREAT) * Math.min(1, t) ** 2) / r;
    return [cx + (x - cx) * k, cz + (z - cz) * k];
  };
  // a lane bends clear of the buildings in the petals and hollows beside it (easing in and out of it; between two, down
  // the middle)
  const BEND = laneR + 0.5, EASE = 0.7;
  const bends = list.filter((p) => p.spot !== "crossing");
  const bendClear = (x, z) => {
    const by = bends.filter((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < 32 * 32);
    for (let pass = 0; pass < 14 && by.length; pass++) {
      let mx = 0, mz = 0;
      for (const p of by) {
        const o = boxOff(p, x, z);
        if (o.d < 1e-6 || o.d > BEND + 4) continue;
        const far = (pass ? EASE * 0.25 : EASE) * Math.log1p(Math.exp((BEND - o.d) / (pass ? EASE * 0.25 : EASE))); // (a soft max(0, BEND - d))
        const gu = (Math.sign(o.u) * o.ou) / o.d, gv = (Math.sign(o.v) * o.ov) / o.d;
        (mx += (gu * o.c + gv * o.s) * far * 0.5), (mz += (-gu * o.s + gv * o.c) * far * 0.5);
      }
      (x += mx), (z += mz);
    }
    return [x, z];
  };
  /** Inside a ring (it carries an arc's lane on round what stands in it). */
  const within = (x, z) => Math.hypot(x - cx, z - cz) < PROM || rounds.some((q) => (x - q.x) ** 2 + (z - q.z) ** 2 < q.r * q.r);
  for (const c of [...fig.circles, ...fig.outer]) {
    yield;
    const raw = (t) => [c.x + Math.sin(t) * FL.R, c.z - Math.cos(t) * FL.R], on = (t) => onLand(...raw(t));
    const STEP = 2 * D2R;
    for (let k = 0; k < 180; k++) {
      let t0 = k * STEP, t1 = t0 + STEP;
      if (fig.inside(...raw((t0 + t1) / 2)) < -0.01) continue; // (a circle past the 19: only what lies inside the flower)
      const in0 = within(...on(t0)), in1 = within(...on(t1));
      if (in0 && in1) continue;
      if (in0 !== in1) {
        // (one end inside a ring: from the ring's own line on)
        let a = t0, b = t1;
        for (let i = 0; i < 24; i++) {
          const m = (a + b) / 2;
          if (within(...on(m)) === in0) a = m;
          else b = m;
        }
        if (in0) t0 = a;
        else t1 = b;
      }
      lay(...bendClear(...on(t0)), ...bendClear(...on(t1)), `arc:${c.name}`);
    }
  }
  const ringRoad = (x, z, r, n, name) => {
    for (let k = 0; k < n; k++) {
      const [a, b] = [(k / n) * 2 * Math.PI, ((k + 1) / n) * 2 * Math.PI];
      lay(x + Math.sin(a) * r, z - Math.cos(a) * r, x + Math.sin(b) * r, z - Math.cos(b) * r, name);
    }
  };
  for (const q of rounds) ringRoad(q.x, q.z, q.r, 32, `ring:${q.id}`);
  ringRoad(cx, cz, PRING, 90, `ring:${P.id}`);
  ringRoad(cx, cz, PROM, 60, "ring:promenade");
  ringRoad(cx, cz, GREAT, 360, "ring:shore");

  // --- the gateways: before each district's building nearest the palace, on its ring; from the six inner crossings'
  // rings a straight path in to the palace's promenade -----------------------------------------------------------------
  const offBy = (a, b) => Math.abs(deg(a - b + 180) - 180);
  const paths = [];
  for (const D of districts) {
    const g = D.gate, b = g.b, [x, z] = at(b, g.r - FL.ring), [px, pz] = at(b, PROM), [ex, ez] = at(b, rb);
    D.gateway = { x, z, b, ry: Math.atan2(x - cx, z - cz) };
    if (g.ring === "r") {
      roads[D.id].push([x, z, ex, ez, `gate:${D.id}`, P.id, FL.lane]);
      roads[P.id].push([ex, ez, px, pz, `gate:${D.id}`, P.id, FL.lane]);
      paths.push({ from: P.id, to: D.id, ax: px, az: pz, bx: x, bz: z, width: FL.lane });
    } else paths.push({ from: P.id, to: D.id, ax: px, az: pz, bx: x, bz: z, width: FL.lane, lanes: true }); // (along the lanes)
  }
  // a path from each front door to the first lane before it
  const lanes = () => Object.values(roads).flat();
  const doorPath = (x, z, ry, segs, name) => {
    const s = Math.sin(ry), c = Math.cos(ry), near = segs.filter((g) => Math.hypot(g[0] - x, g[1] - z) < 60);
    for (let t = 0; t < 45; t += 0.25) {
      const px = x + s * t, pz = z + c * t;
      if (near.some((g) => segDist(px, pz, g[0], g[1], g[2], g[3]) < 0.35)) return t > 0.5 ? void lay(x, z, px, pz, name) : undefined;
    }
    // (no lane straight ahead: the nearest one)
    let best = null, bd = Infinity;
    for (const g of near) {
      const d = Math.hypot((g[0] + g[2]) / 2 - x, (g[1] + g[3]) / 2 - z);
      if (d < bd) (bd = d), (best = g);
    }
    if (best) lay(x, z, (best[0] + best[2]) / 2, (best[1] + best[3]) / 2, name);
  };
  {
    const segs = lanes();
    for (const [k, p] of list.entries()) {
      if (k % 16 === 0) yield;
      doorPath(p.front.x, p.front.z, p.ry, segs, `door:${p.id}`);
    }
    yield;
  }
  const laneSegs = lanes();
  const offLanes = (x, z) => {
    let d = Infinity;
    for (const s of laneSegs) if (Math.abs(s[0] - x) < 30 && Math.abs(s[1] - z) < 30) d = Math.min(d, segDist(x, z, s[0], s[1], s[2], s[3]) - laneR);
    return d;
  };

  // --- arrivals ------------------------------------------------------------------------------------------------------
  const clear = (x, z, r, lanes = false) => {
    for (const p of list) if (Math.hypot(p.x - x, p.z - z) < p.fit + r) return false;
    if (lanes && offLanes(x, z) < r) return false;
    const isl = islandAt(x, z);
    return isl !== null && field(isl, x, z) < -3;
  };
  const clearNear = (x, z, r, away = null, lanes = false) => {
    for (let k = 0; k < 900; k++) {
      const t = k * 2.399963, d = Math.sqrt(k) * 1.6;
      const px = x + Math.cos(t) * d, pz = z + Math.sin(t) * d;
      if (away && Math.hypot(px - away[0], pz - away[1]) < 5) continue;
      if (clear(px, pz, r, lanes)) return [px, pz];
    }
    return [x, z];
  };
  const hearts = { [P.id]: [lpx, lpz] };
  const arrivals = { [P.id]: { x: lpx, z: lpz + 3, ry: Math.PI } };
  for (const D of districts) {
    hearts[D.id] = [D.spots.reduce((s, p) => s + p.x, 0) / D.spots.length, D.spots.reduce((s, p) => s + p.z, 0) / D.spots.length];
    const g = D.gateway, ry = g.ry; // on the ring before its building nearest the palace, facing its front
    const [ax, az] = clearNear(g.x, g.z, 3.5);
    // its star gate home: beside it, off the lanes
    const [rx, rz] = clearNear(ax + Math.cos(ry) * 10 - Math.sin(ry) * 6, az - Math.sin(ry) * 10 - Math.cos(ry) * 6, 3.4, [ax, az], true);
    arrivals[D.id] = { x: ax, z: az, ry, ring: { x: rx, z: rz } };
  }

  yield;
  // --- portals: the Deck's (one to every district, and out to worlds of their own), the Fun Fair's, the Sendlands' ----
  const portals = [];
  const deckRing = deck.r * 0.5; // (an inner ring round the spire: the rim is left clear for the view)
  // each its own colour: a district's own (as its warp ring on the old Launchpad burned), a world's its world's
  // (DECK_WORLDS). Evenly spaced round the spire: the districts' in their order round, the worlds' in the gaps between
  // them that leave every district's portal nearest its district (the fewest degrees off, at worst), the ring turned to
  // suit (the mean of how far each is from its slot)
  const toDistricts = districts.map((D) => ({ id: D.id, b: D.mid, label: D.name, color: D.color })).sort((p, q) => p.b - q.b);
  const step = 360 / (toDistricts.length + DECK_WORLDS.length);
  let best = null;
  const tryGaps = (gaps, from) => {
    if (gaps.length === DECK_WORLDS.length) {
      const seq = toDistricts.flatMap((t, i) => [t, ...gaps.filter((g) => g === i).map(() => null)]);
      const turn = Math.atan2(...[Math.sin, Math.cos].map((f) => seq.reduce((s, t, k) => s + (t ? f((t.b - k * step) * D2R) : 0), 0))) / D2R;
      const worst = Math.max(...seq.map((t, k) => (t ? offBy(turn + k * step, t.b) : 0)));
      if (!best || worst < best.worst - 1e-9) best = { seq, turn, worst };
      return;
    }
    for (let g = from; g < toDistricts.length; g++) tryGaps([...gaps, g], g);
  };
  tryGaps([], 0);
  let nextWorld = 0;
  const deckTo = best.seq.map((t, k) => ({ ...(t ?? DECK_WORLDS[nextWorld++]), b: deg(best.turn + k * step) }));
  for (const t of deckTo) {
    const x = cx + Math.sin(t.b * D2R) * deckRing, z = cz - Math.cos(t.b * D2R) * deckRing;
    portals.push({ id: t.id, x, z, y: deck.y, ry: Math.atan2(x - cx, z - cz), href: t.href, label: t.label, color: t.color, region: P.id, deck: true });
  }
  // where you arrive: on the Deck's rim halfway between two portals, in the gap nearest ARRIVE, facing out over it all,
  // the camera behind you looking down on the city between them (never through one)
  {
    const sb = deckTo.map((t) => deg(t.b + step / 2)).reduce((a, b) => (offBy(b, ARRIVE) < offBy(a, ARRIVE) ? b : a));
    const [sx, sz] = at(sb, deck.r - 3);
    const ry = Math.atan2(sx - cx, sz - cz);
    launchpad.spawn = { x: sx, y: deck.y + 0.6, z: sz, ry, view: { yaw: ry + Math.PI, pitch: 0.9, dist: 12 } }; // (down through the glass Deck)
    // Sendy, the host, right beside where you arrive (the owner, 2026-12-26): two steps off to the side, his name in
    // view on a phone too, out of your way, looking at you as you come in (social/npcs.js stands him here)
    const hx = sx - Math.sin(ry) * 0.5 - Math.cos(ry) * 1.95, hz = sz - Math.cos(ry) * 0.5 + Math.sin(ry) * 1.95;
    launchpad.host = { x: hx, y: deck.y, z: hz, ry: Math.atan2(sx - hx, sz - hz) };
  }
  // a district's own portals (the Fun Fair's, out to Send Golf and the Colosseum; the Keep's, to the Sendlands): down the petals from one of its
  // crossings toward the next (universe3d.json `portals`: [id, href, label, from, to]), facing the palace
  for (const D of districts)
    for (const [id, href, label, from, to] of D.spec.portals ?? []) {
      const a = fig.points.get(from), b = fig.points.get(to), t = (FL.ring + 14) / FL.R;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      portals.push({ id, x, z, ry: Math.atan2(cx - x, cz - z), href, label, region: D.id });
    }
  // the petals and hollows with nothing on them: each district's parks, the nearest the palace first
  {
    const built = new Set([...Object.values(P.places ?? {}), ...districts.flatMap((D) => D.spec.points)]);
    for (const D of districts) D.parks = [];
    for (const q of fig.points.values()) {
      const r = Math.hypot(q.x - cx, q.z - cz);
      if (q.kind === "crossing" || built.has(q.name) || r < rb + 15 || room(q.x, q.z) < 12) continue;
      districts.find((D) => D.id === regionAt(q.x, q.z))?.parks.push({ x: q.x, z: q.z, r, name: q.name, kind: q.kind });
    }
    for (const D of districts) D.parks.sort((p, q) => p.r - q.r || (p.name < q.name ? -1 : 1));
  }
  // --- the sports' stadiums (the owner, 2026-12-09: "add the sports stadium's into remaining outer open sections of the
  // flower of life, make them small enough to fit like the other buildings"): universe3d.json `arenas` (sports/arenas.js
  // what each is), each in an open hollow out on the flower's outer rings with the room for it (its land, the lanes and
  // the buildings `r` + a margin off), one in each district's farthest out (its sport `by` district), the `extra` where
  // they stand farthest from the rest; the main gate toward the palace, a path from it to the first lane. What's left of
  // the parks stays parks.
  const arenas = [];
  if (json.arenas) {
    const AR = json.arenas, ar = AR.r ?? 11.5, cands = [];
    for (const D of districts)
      for (const s of D.parks) {
        if (s.kind !== "hollow" || s.r < (AR.minR ?? 200) || room(s.x, s.z) < ar + 4 || offLanes(s.x, s.z) < ar + 1.2 || offPlaces(s.x, s.z) < ar + 3) continue;
        if (portals.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < ar + 8)) continue;
        cands.push({ D, s, room: room(s.x, s.z) });
      }
    const seat = (sport, c) => {
      c.taken = true;
      c.D.parks = c.D.parks.filter((p) => p !== c.s);
      arenas.push({ id: sport, sport, x: c.s.x, z: c.s.z, ry: Math.atan2(cx - c.s.x, cz - c.s.z), r: ar, region: c.D.id });
    };
    for (const [id, sport] of Object.entries(AR.by ?? {})) {
      const c = cands.filter((q) => !q.taken && q.D.id === id).sort((p, q) => q.s.r - p.s.r || q.room - p.room)[0];
      if (c) seat(sport, c);
    }
    for (const sport of AR.extra ?? []) {
      const gap = (q) => Math.min(Infinity, ...arenas.map((a) => Math.hypot(a.x - q.s.x, a.z - q.s.z)));
      const c = cands.filter((q) => !q.taken).sort((p, q) => gap(q) - gap(p))[0];
      if (c) seat(sport, c);
    }
    for (const a of arenas) doorPath(a.x + Math.sin(a.ry) * (ar + 3), a.z + Math.cos(a.ry) * (ar + 3), a.ry, laneSegs, `door:${a.id}`); // (its end a step off the gate)
  }

  // each district's stretch of the shore: the longest run of bearings (½° apart) whose shore is its own ground (its jet
  // skis are moored along it: jetski.js shoreMoorings; its share of the bearings, a0/w, needn't meet the sea)
  {
    const own = [], far = 3 * FL.R + REACH;
    for (let k = 0; k < 720; k++) {
      const sx = Math.sin(k * 0.5 * D2R), sz = -Math.cos(k * 0.5 * D2R);
      let r = rb;
      while (r < far && landAt(cx + sx * r, cz + sz * r) < -3) r += 1;
      own.push(r < far ? regionAt(cx + sx * r, cz + sz * r) : null);
    }
    for (const D of districts) {
      let best = null;
      for (let k = 0; k < 720; k++) {
        if (own[k] !== D.id || own[(k + 719) % 720] === D.id) continue;
        let n = 0;
        while (n < 720 && own[(k + n) % 720] === D.id) n++;
        if (!best || n > best.n) best = { k, n };
      }
      if (best) D.shore = { a0: best.k / 2, w: best.n / 2 };
    }
  }

  // the whole world's bounds (the minimap, the fog)
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (const r of regionIds) {
    const g = islands[r];
    bx0 = Math.min(bx0, g.x0);
    bz0 = Math.min(bz0, g.z0);
    bx1 = Math.max(bx1, g.x0 + g.w * g.res);
    bz1 = Math.max(bz1, g.z0 + g.h * g.res);
  }

  // --- the beaches (the owner, 2026-12-05: "more like a beach with a gradual incline than a straight drop off") ---------
  // The land's flat ground ends `in` m inside its shore; from there the sand falls away, easing in, then at one slope to
  // `deep` m under the ground, `wide` m out into the sea (a sandy beach about 1 in 3, its waterline some 7 m past the
  // edge). Beside a building, a road, an arrival, a portal or a `keep` spot the ground stays flat and the beach starts
  // past it (near the edge, a steeper one from 0.8 m in, so the water is always there). One height grid over the land
  // (1 m), sampled by groundAt (collide.js, player.js, swim.js); islands.js draws each part's own stretch of it.
  const drop = (f, out) => {
    const t = Math.max(0, Math.min(1, (f + BEACH.in) / (BEACH.in + out)));
    return (-BEACH.deep * (t < 0.25 ? 2 * t * t : t - 0.125)) / 0.875;
  };
  const keepDiscs = [
    ...[...places.values()].map((p) => [p.x, p.z, p.fit + 2]),
    [palace.stair.foot.x, palace.stair.foot.z, palace.stair.foot.r],
    ...Object.values(arrivals).flatMap((a) => [[a.x, a.z, 3.5], ...(a.ring ? [[a.ring.x, a.ring.z, 3.5]] : [])]),
    ...portals.map((q) => [q.x, q.z, 3.5]),
    ...arenas.map((a) => [a.x, a.z, a.r + 2]),
    [launchpad.x, launchpad.z, launchpad.r + 2],
    ...(BEACH.keep ?? []), // (twinned spots on the ground by the shore, universe3d.json beach.keep: none since it's all one land)
  ];
  // what stands near the shore, by 16 m cell (past 12 m from the flat's edge nothing changes the sand)
  const CELL = 16, NEAR = BEACH.wide + BEACH.in + 1.5, cells = new Map();
  const file = (x0, z0, x1, z1, item) => {
    for (let j = Math.floor((z0 - NEAR) / CELL); j <= Math.floor((z1 + NEAR) / CELL); j++)
      for (let i = Math.floor((x0 - NEAR) / CELL); i <= Math.floor((x1 + NEAR) / CELL); i++) {
        const key = i * 4096 + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(item);
      }
  };
  for (const d of keepDiscs) file(d[0] - d[2], d[1] - d[2], d[0] + d[2], d[1] + d[2], d);
  for (const s of Object.values(roads).flat()) file(Math.min(s[0], s[2]) - 3, Math.min(s[1], s[3]) - 3, Math.max(s[0], s[2]) + 3, Math.max(s[1], s[3]) + 3, s);
  /** How far (x, z) is from the nearest thing the ground stays flat round (m; ≤ 0 on it). */
  const keepGap = (x, z) => {
    let d = 1e9;
    for (const s of cells.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) ?? []) d = Math.min(d, s.length === 3 ? Math.hypot(x - s[0], z - s[1]) - s[2] : segDist(x, z, s[0], s[1], s[2], s[3]) - 3);
    return d;
  };
  // ys: the beach's height (drawn, past its foot too); lim: how far past its foot (> 0: open water, no ground)
  const ys = new Float32Array(gw * gh), lim = new Float32Array(gw * gh).fill(-99);
  for (let j = 0; j < gh; j++) {
    if (j % 100 === 0) yield;
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i, f = land[k], out = BEACH.wide;
      if (f <= -BEACH.in) continue; // (flat: 0)
      lim[k] = f - out;
      if (f > out) {
        ys[k] = -BEACH.deep - (f - out) * 1.2; // (past its foot: down to the seabed, drawn only)
        continue;
      }
      // the beach from wherever the flat ground ends: the land's flat, or what stands near its edge
      const kd = keepGap(gx0 + i * RES, gz0 + j * RES);
      ys[k] = Math.min(drop(Math.min(f, -BEACH.in + Math.max(0, kd - 0.6)), out), -BEACH.deep * Math.max(0, Math.min(1, (f + 0.8) / (out + 0.8))));
    }
  }
  /** Region r's stretch of it on its own grid, for islands.js (own: the 1 m squares that are its to draw). */
  const shores = {};
  const shoreOf = (r) => {
    const g = islands[r];
    if (!g) return null;
    if (shores[r]) return shores[r];
    const n = g.w * g.h, S = (shores[r] = { ys: new Float32Array(n), lim: new Float32Array(n), own: new Uint8Array(n) });
    for (let j = 0; j < g.h; j++) {
      const from = (j + g.dj) * gw + g.di, k = j * g.w;
      S.ys.set(ys.subarray(from, from + g.w), k);
      S.lim.set(lim.subarray(from, from + g.w), k);
    }
    const cut = cutGrid(r, g.x0 + 0.5 * RES, g.z0 + 0.5 * RES, g.w, g.h);
    for (let k = 0; k < n; k++) S.own[k] = cut[k] <= 0 ? 1 : 0;
    return S;
  };
  /** The ground's height at (x, z): 0 on the land's flat, the beach's sand round its shore, -Infinity over the water. */
  const groundAt = (x, z) => {
    const fx = (x - gx0) / RES, fz = (z - gz0) / RES;
    if (fx < 0 || fz < 0 || fx >= gw - 1 || fz >= gh - 1) return -Infinity;
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * gw + i;
    const lerp = (a) => {
      const p = a[k] + (a[k + 1] - a[k]) * tx;
      return p + (a[k + gw] + (a[k + gw + 1] - a[k + gw]) * tx - p) * tz;
    };
    return lerp(lim) > 0 ? -Infinity : lerp(ys);
  };

  return {
    kind: "spiral",
    version: json.version, // (a saved spot from before the last change of layout: lastspot.js relaidSpot)
    beach: BEACH,
    groundAt,
    shoreOf, // (islands.js draws the beach from it: { ys, lim, own } on the part's own grid)
    land: { x0: gx0, z0: gz0, w: gw, h: gh, res: RES, f: land }, // (the whole land's field: one shore round it all)
    landAt,
    places,
    roads,
    islands,
    bridges,
    paths, // (from the palace to each gateway: straight to the six inner crossings' rings, along the lanes to the other two)
    keepOut: K, // (what stands past the land: the jet ski course)
    stadiums: json.stadiums ?? null, // (the stadium islands standing in its sea: sports/stadiums.js stadiumsOf)
    launchpad,
    arrivals,
    portals,
    arenas, // (the sports' stadiums: sports/arenas.js, arenas-draw.js)
    hearts,
    regionIds,
    regions: Object.fromEntries(regionIds.map((r) => [r, { id: r, name: DIST[r]?.name ?? r, color: DIST[r]?.color ?? "#ffffff", music: DIST[r]?.music ?? "title", does: DIST[r]?.does ?? "" }])),
    bounds: [bx0, bz0, bx1, bz1],
    center: [cx, cz], // the world's center (the beach ring, the mountains and the server's edge round it), not the bounds' middle
    field,
    islandAt,
    regionAt,
    to3: (r, x, y) => [x, y], // (its positions are its own: the 2D map is made from them, tools/universe-map.mjs)
    center: [cx, cz],
    palace,
    districts: districts.map((D) => ({ id: D.id, name: D.name, short: D.short, color: D.color, a0: D.a0, w: D.w, mid: D.mid, shore: D.shore, gateway: D.gateway, points: D.spec.points, parks: D.parks.map((s) => ({ x: s.x, z: s.z })) })),
    flower: { R: FL.R, turn: FL.turn, lane: FL.lane, ring: FL.ring, circles: fig.circles.map((c) => ({ name: c.name, x: c.x, z: c.z })) }, // (the figure: the map draws it, the test checks the layout against it)
  };
}
