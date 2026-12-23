// Send Racing's ten tracks (UNIVERSE.md §4 "Send Racing"): each a loop through a scene from somewhere in the world (a
// city's boulevards, an alpine pass, desert dunes, a cliff road over the sea, a rainforest trail, a snowy pine forest,
// a canal city, a neon night city, a red rock canyon, an island harbour), all original layouts, no real circuit's
// name or shape. Pure maths, shared by the page (racing/main.js drives on them, racing/scene.js draws them) and the
// server (game/meta/racing.mjs judges every lap by their gates); the cars and their physics are the Send Sky Circuit's
// (meta/circuit/cars.js, physics.js), so a car feels the same on any of them.
//
// A course is drawn as a polygon of corners, each rounded to its own radius (`rounded`): the straights stay straight,
// every corner is the arc it says, and the deck's height runs along the polygon from corner to corner. The track itself
// is meta/circuit/track.js `buildLoop` (the same deck, barriers, gates and grid as the Sky Circuit's), driven in the
// corners' order from the start line on the first straight.
//
// What's on a course (placed by straight and fraction along it, or by lap fraction): obstacles (cones, barrels, rocks,
// bales, logs, crates, bollards, snowmen: `OBSTACLES`, each solid or knocked aside), zones across the deck (ice, mud,
// sand, water: grip or drag), boost pads (a burst of nitro) and jumps (a crest or a kicker across the whole deck that
// throws a car into the air at speed). `courseStep` does what they do to a car after each physics step, the same on the
// page and in the server's NPC racers.
//
//   const K = courseOf("alpine");   K.T (the track), K.obstacles, K.zones, K.pads, K.jumps, K.minLapMs
//   courseStep(K, c, dt, sBefore, knocked) → events [{ type: "hit" | "knock" | "jump" | "splash" | "pad", ... }]
import { buildLoop } from "../meta/circuit/track.js";
import { CAR_VMAX } from "../meta/circuit/cars.js";
import { pin as clamp, wrapAngle as wrapPi } from "../helpers.js";

const D2R = Math.PI / 180;

/**
 * A closed polygon of corners [x, z, height, radius] → the track's control points [x, z, height]: every corner an arc of
 * its radius (a point each ~10°), the straights between them sampled every ~40 m, from `startF` of the way along the
 * first straight (corner 0 → corner 1). Answers the points and each straight's ends ({ a: [x, z], b: [x, z] }, edge i
 * from corner i to corner i + 1).
 */
export function rounded(V, startF = 0.5) {
  const n = V.length, corners = [];
  for (let i = 0; i < n; i++) {
    const [x, z, y, r] = V[i], p = V[(i - 1 + n) % n], q = V[(i + 1) % n];
    let ax = p[0] - x, az = p[1] - z, bx = q[0] - x, bz = q[1] - z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    (ax /= la), (az /= la), (bx /= lb), (bz /= lb);
    const th = Math.acos(clamp(ax * bx + az * bz, -1, 1)), d = r / Math.tan(th / 2);
    const t1 = [x + ax * d, z + az * d], t2 = [x + bx * d, z + bz * d];
    let mx = ax + bx, mz = az + bz;
    const ml = Math.hypot(mx, mz) || 1;
    const c = [x + (mx / ml) * (r / Math.sin(th / 2)), z + (mz / ml) * (r / Math.sin(th / 2))];
    const a0 = Math.atan2(t1[1] - c[1], t1[0] - c[0]), a1 = Math.atan2(t2[1] - c[1], t2[0] - c[0]), da = wrapPi(a1 - a0);
    const k = Math.max(2, Math.ceil(Math.abs(da) / (10 * D2R))), arc = [];
    for (let j = 0; j <= k; j++) arc.push([c[0] + Math.cos(a0 + (da * j) / k) * r, c[1] + Math.sin(a0 + (da * j) / k) * r]);
    corners.push({ d, t1, t2, arc, y, len: lb });
  }
  // the plan first (each corner's arc middle marked), then the heights: corner to corner along the way, eased
  const pts = [], edges = [], anchor = new Map(); // point index → corner
  const line = (from, to, f0 = 0, f1 = 1) => {
    const L = Math.hypot(to[0] - from[0], to[1] - from[1]) * (f1 - f0), k = Math.max(1, Math.round(L / 40));
    for (let j = 0; j < k; j++) {
      const f = f0 + ((f1 - f0) * j) / k;
      pts.push([from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, 0]);
    }
  };
  for (let i = 0; i < n; i++) {
    const A = corners[i], B = corners[(i + 1) % n];
    edges.push({ a: A.t2, b: B.t1 });
    if (A.d + B.d > A.len + 1e-6) throw new Error(`corners ${i} and ${(i + 1) % n} overlap on their straight (${Math.round(A.d)} + ${Math.round(B.d)} > ${Math.round(A.len)} m)`);
  }
  // from the start on the first straight, round every corner, back to the start
  line(edges[0].a, edges[0].b, startF, 1);
  for (let k = 1; k <= n; k++) {
    const i = k % n, C = corners[i];
    for (let j = 1; j < C.arc.length - 1; j++) {
      if (j === Math.floor(C.arc.length / 2)) anchor.set(pts.length, i);
      pts.push([C.arc[j][0], C.arc[j][1], 0]);
    }
    if (i !== 0) line(edges[i].a, edges[i].b);
  }
  line(edges[0].a, edges[0].b, 0, startF);
  const cum = [0];
  for (let j = 1; j < pts.length; j++) cum.push(cum[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
  const total = cum.at(-1) + Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]);
  const marks = [...anchor.entries()].map(([j, i]) => ({ s: cum[j], y: V[i][2] }));
  for (let j = 0; j < pts.length; j++) {
    const s = cum[j];
    let k = marks.findIndex((m) => m.s > s);
    const B = k < 0 ? { s: marks[0].s + total, y: marks[0].y } : marks[k], A = k <= 0 ? { s: marks.at(-1).s - (k < 0 ? 0 : total), y: marks.at(-1).y } : marks[k - 1];
    const t = (s - A.s) / (B.s - A.s || 1), e = t * t * (3 - 2 * t);
    pts[j][2] = A.y + (B.y - A.y) * e;
  }
  return { points: pts, edges };
}

/**
 * The obstacles: radius (m), solid (a car bounces off it) or knocked aside (it takes a little speed and goes flying, on
 * that screen), and how tall it's drawn.
 */
export const OBSTACLES = {
  cone: { r: 0.35, solid: false, h: 0.75, keep: 0.94 },
  barrel: { r: 0.45, solid: false, h: 0.95, keep: 0.86 },
  bale: { r: 0.8, solid: false, h: 1.1, keep: 0.8 },
  snowman: { r: 0.7, solid: false, h: 1.8, keep: 0.84 },
  crate: { r: 0.6, solid: false, h: 0.9, keep: 0.85 },
  tumble: { r: 0.6, solid: false, h: 0.9, keep: 0.97 },
  bollard: { r: 0.22, solid: true, h: 0.9 },
  barrier: { r: 0.6, solid: true, h: 0.85 },
  rock: { r: 1.3, solid: true, h: 1.4 },
};
/** The zones: what each does to a car's tires (`slip`: the grip of a slick) or its speed (`drag`: per second). */
export const ZONES = {
  ice: { slip: true, drag: 0.02, name: "Black ice" },
  mud: { drag: 0.55, name: "Mud" },
  sand: { drag: 0.32, name: "Soft sand" },
  water: { drag: 0.4, splash: true, name: "Water" },
};
export const PAD = { len: 12, w: 0.36, s: 1.1 }; // a boost pad: m long, a share of the deck wide, s of nitro
export const JUMP = { minU: 12, k: 0.12, vyMax: 5.5, len: 7 }; // a jump: m/s to leave the ground, its kick (vy per m/s), its ramp's length
export const LAPS = [1, 2, 3, 5];

/**
 * The ten courses. `corners` [x, z, height, radius]; `width` m between the barriers; `wall` the barriers' kind (drawn);
 * `theme` (scene.js: the sky, light, ground, water, scenery); `start` how far along the first straight the line is.
 * Placements: `at: [straight, fraction]` (along the straight between its corners), `o` across the deck (−1 left … 1
 * right, of half its width).
 */
export const COURSES = [
  {
    id: "boulevard",
    name: "Grand Boulevard",
    place: "a European capital's boulevards",
    emoji: "🏛️",
    blurb: "Stone avenues, cafés and a fountain plaza: tight city corners and a cone chicane.",
    theme: "city",
    width: 16,
    wall: "jersey",
    start: 0.42,
    corners: [[-330, 10, 2, 32], [250, 10, 2, 26], [330, 180, 2, 26], [150, 230, 2, 70], [40, 330, 2, 26], [-170, 330, 2, 30], [-215, 170, 2, 40], [-380, 150, 2, 30]],
    obstacles: [{ k: "cone", at: [2, 0.35], o: [-0.7, -0.45, -0.2] }, { k: "cone", at: [2, 0.55], o: [0.2, 0.45, 0.7] }, { k: "cone", at: [2, 0.75], o: [-0.7, -0.45, -0.2] }, { k: "barrier", at: [4, 0.5], o: [-0.6, 0.6] }, { k: "bollard", at: [6, 0.4], o: [-0.55, 0, 0.55] }],
    zones: [],
    pads: [{ at: [0, 0.8], o: -0.4 }, { at: [5, 0.5], o: 0.4 }],
    jumps: [],
  },
  {
    id: "alpine",
    name: "Alpine Pass",
    place: "a high pass in the Alps",
    emoji: "🏔️",
    blurb: "Three hairpins up a mountainside, a summit run under snowy peaks, a fast valley home.",
    theme: "alpine",
    width: 15,
    wall: "rail",
    start: 0.45,
    corners: [[-300, 210, 2, 50], [210, 210, 6, 40], [310, 120, 14, 30], [60, 60, 30, 22], [310, 0, 46, 22], [60, -60, 62, 22], [270, -150, 78, 36], [0, -240, 88, 70], [-260, -170, 72, 44], [-170, -40, 52, 32], [-350, 60, 26, 44]],
    obstacles: [{ k: "rock", at: [7, 0.4], o: [-0.45] }, { k: "rock", at: [8, 0.55], o: [0.5] }, { k: "bale", at: [3, 0.98], o: [0.82, 0.55] }, { k: "bale", at: [4, 0.98], o: [-0.82, -0.55] }, { k: "cone", at: [9, 0.5], o: [-0.2, 0.05, 0.3] }],
    zones: [{ k: "ice", at: [7, 0.62], len: 30, o: [-1, 0.2] }],
    pads: [{ at: [0, 0.75], o: 0.35 }, { at: [10, 0.5], o: -0.35 }],
    jumps: [],
  },
  {
    id: "dunes",
    name: "Dune Sea",
    place: "the great sand seas of the Sahara",
    emoji: "🏜️",
    blurb: "Wide open sand: dune crests to fly off, soft drifts, an oasis of palms.",
    theme: "desert",
    width: 22,
    wall: "berm",
    start: 0.5,
    corners: [[-360, -90, 3, 90], [10, -270, 9, 110], [390, -120, 4, 80], [310, 160, 13, 70], [70, 90, 3, 50], [-70, 300, 9, 90], [-390, 210, 2, 80]],
    obstacles: [{ k: "rock", at: [1, 0.3], o: [0.6] }, { k: "tumble", at: [2, 0.45], o: [-0.5, 0.2] }, { k: "barrel", at: [4, 0.5], o: [-0.6, -0.3, 0.6] }, { k: "rock", at: [5, 0.3], o: [-0.55] }],
    zones: [{ k: "sand", at: [1, 0.7], len: 40, o: [-1, -0.1] }, { k: "sand", at: [5, 0.6], len: 36, o: [0.1, 1] }, { k: "sand", at: [6, 0.4], len: 30, o: [-1, -0.25] }],
    pads: [{ at: [6, 0.8], o: 0.35 }],
    jumps: [{ at: [0, 0.82] }, { at: [3, 0.5] }, { at: [6, 0.62] }],
  },
  {
    id: "coast",
    name: "Cliff Coast",
    place: "a coast road on cliffs over the ocean",
    emoji: "🌊",
    blurb: "Coves and headlands high over the surf, a lighthouse, a tunnel through the rock.",
    theme: "coast",
    width: 15,
    wall: "rail",
    start: 0.8,
    corners: [[-420, -180, 30, 50], [-210, -250, 38, 60], [0, -190, 44, 50], [200, -255, 40, 60], [410, -195, 32, 45], [430, 70, 20, 40], [200, 130, 14, 60], [10, 60, 22, 45], [-200, 150, 18, 60], [-430, 80, 24, 45]],
    obstacles: [{ k: "cone", at: [5, 0.4], o: [0.5, 0.75] }, { k: "barrel", at: [5, 0.6], o: [0.55] }, { k: "rock", at: [2, 0.5], o: [-0.6] }, { k: "barrier", at: [8, 0.5], o: [-0.5, 0.5] }],
    zones: [{ k: "water", at: [6, 0.5], len: 24, o: [-1, 0] }],
    pads: [{ at: [1, 0.5], o: -0.35 }, { at: [3, 0.5], o: 0.35 }],
    jumps: [],
    tunnel: { at: [3, 0.5], len: 90 },
  },
  {
    id: "jungle",
    name: "Jungle Trail",
    place: "a rainforest in the tropics",
    emoji: "🌴",
    blurb: "A red-dirt trail under the canopy: a river ford, mud, logs to jump.",
    theme: "jungle",
    width: 14,
    wall: "logs",
    start: 0.78,
    corners: [[-300, 0, 5, 32], [-150, -130, 9, 36], [20, -60, 6, 26], [160, -210, 10, 36], [330, -120, 4, 40], [260, 60, 1, 30], [340, 210, 6, 34], [120, 250, 9, 30], [10, 120, 5, 26], [-160, 270, 7, 40], [-340, 170, 4, 36]],
    obstacles: [{ k: "rock", at: [3, 0.5], o: [0.55] }, { k: "barrel", at: [7, 0.5], o: [-0.4, 0.3] }, { k: "rock", at: [9, 0.35], o: [-0.5] }],
    zones: [{ k: "water", at: [5, 0.5], len: 26, o: [-1, 1] }, { k: "mud", at: [2, 0.5], len: 28, o: [-1, 0.3] }, { k: "mud", at: [8, 0.5], len: 26, o: [-0.3, 1] }],
    pads: [{ at: [4, 0.5], o: 0.3 }, { at: [9, 0.7], o: -0.3 }],
    jumps: [{ at: [1, 0.55], log: true }, { at: [6, 0.6], log: true }],
  },
  {
    id: "pines",
    name: "Northern Pines",
    place: "a snowy pine forest in the far north",
    emoji: "🌲",
    blurb: "Packed snow between tall firs, black ice, a frozen lake under the northern lights.",
    theme: "snow",
    width: 16,
    wall: "snow",
    start: 0.5,
    corners: [[-330, -60, 6, 44], [-130, -230, 12, 50], [150, -210, 8, 44], [320, -40, 4, 60], [230, 170, 2, 50], [0, 250, 2, 70], [-210, 170, 6, 40], [-100, 50, 10, 30], [-310, 100, 8, 36]],
    obstacles: [{ k: "snowman", at: [1, 0.5], o: [-0.5, 0.45] }, { k: "snowman", at: [6, 0.5], o: [0] }, { k: "rock", at: [2, 0.4], o: [0.55] }, { k: "bale", at: [7, 0.98], o: [0.8, 0.55] }],
    zones: [{ k: "ice", at: [4, 0.5], len: 70, o: [-1, 1] }, { k: "ice", at: [2, 0.65], len: 22, o: [-1, 0] }, { k: "ice", at: [8, 0.5], len: 20, o: [0, 1] }],
    pads: [{ at: [0, 0.8], o: 0.35 }, { at: [3, 0.5], o: -0.35 }],
    jumps: [{ at: [5, 0.5] }],
  },
  {
    id: "canals",
    name: "Canal City",
    place: "a city of canals and bridges",
    emoji: "🛶",
    blurb: "Cobbled quays, tall gabled houses, humpback bridges to fly over the water.",
    theme: "canal",
    width: 14,
    wall: "quay",
    start: 0.62,
    corners: [[-310, -160, 2, 24], [110, -160, 2, 24], [110, -40, 2, 24], [310, -40, 2, 24], [310, 170, 2, 24], [-50, 170, 2, 24], [-50, 40, 2, 24], [-310, 40, 2, 24]],
    obstacles: [{ k: "crate", at: [3, 0.6], o: [0.55, -0.2] }, { k: "bollard", at: [4, 0.25], o: [-0.6, 0.6] }, { k: "cone", at: [7, 0.5], o: [-0.3, 0, 0.3] }, { k: "crate", at: [5, 0.65], o: [-0.5] }],
    zones: [],
    pads: [{ at: [0, 0.85], o: 0.35 }, { at: [4, 0.7], o: -0.35 }],
    jumps: [{ at: [0, 0.2], bridge: true }, { at: [4, 0.5], bridge: true }, { at: [7, 0.4], bridge: true }],
  },
  {
    id: "neon",
    name: "Neon Nights",
    place: "a megacity's streets at night",
    emoji: "🌃",
    blurb: "Rain-wet streets under towers of neon, an overpass and a kicker to fly off.",
    theme: "neon",
    width: 16,
    wall: "neon",
    start: 0.5,
    corners: [[-310, -210, 2, 30], [210, -210, 2, 30], [330, -60, 9, 40], [200, 90, 13, 45], [330, 230, 6, 30], [-80, 230, 2, 30], [-80, 60, 2, 25], [-330, 60, 2, 30]],
    obstacles: [{ k: "cone", at: [5, 0.45], o: [-0.6, -0.3] }, { k: "barrier", at: [6, 0.5], o: [0.45] }, { k: "barrel", at: [1, 0.5], o: [-0.5, 0.55] }],
    zones: [{ k: "water", at: [0, 0.25], len: 22, o: [0, 1] }, { k: "water", at: [4, 0.5], len: 26, o: [-1, 0.1] }],
    pads: [{ at: [0, 0.8], o: -0.35 }, { at: [4, 0.25], o: 0.35 }, { at: [7, 0.5], o: -0.35 }],
    jumps: [{ at: [2, 0.62] }],
  },
  {
    id: "canyon",
    name: "Red Rock Canyon",
    place: "the red rock canyons of the desert southwest",
    emoji: "🏜️",
    blurb: "Between towering red walls, under a stone arch, over a dry gully.",
    theme: "canyon",
    width: 18,
    wall: "rocks",
    start: 0.5,
    corners: [[-380, 0, 1, 60], [-150, -200, 6, 70], [150, -160, 12, 50], [360, -260, 18, 70], [420, 40, 10, 60], [200, 220, 4, 60], [-20, 120, 1, 50], [-220, 260, 2, 70]],
    obstacles: [{ k: "rock", at: [1, 0.45], o: [-0.5] }, { k: "rock", at: [4, 0.4], o: [0.5] }, { k: "tumble", at: [5, 0.5], o: [-0.4, 0.3] }, { k: "rock", at: [7, 0.5], o: [0.45] }],
    zones: [{ k: "sand", at: [2, 0.5], len: 30, o: [-1, -0.15] }, { k: "sand", at: [6, 0.5], len: 30, o: [0.15, 1] }],
    pads: [{ at: [0, 0.8], o: -0.35 }, { at: [3, 0.5], o: 0.35 }],
    jumps: [{ at: [4, 0.75] }, { at: [7, 0.7] }],
    arch: { at: [3, 0.25] },
  },
  {
    id: "harbour",
    name: "Harbor Isle",
    place: "an island harbor on a warm sea",
    emoji: "⛵",
    blurb: "Along the quay past the boats, up through a white village to the windmills and down.",
    theme: "harbour",
    width: 14,
    wall: "whitewall",
    start: 0.5,
    corners: [[-310, 0, 2, 26], [260, 0, 2, 30], [330, -120, 10, 28], [150, -170, 18, 26], [260, -310, 30, 36], [0, -370, 40, 60], [-260, -290, 30, 40], [-120, -165, 16, 26], [-330, -120, 8, 30]],
    obstacles: [{ k: "crate", at: [0, 0.25], o: [0.6] }, { k: "barrel", at: [0, 0.65], o: [-0.6] }, { k: "bollard", at: [2, 0.5], o: [-0.5, 0.5] }, { k: "crate", at: [7, 0.5], o: [0.45, -0.1] }],
    zones: [],
    pads: [{ at: [0, 0.9], o: 0.35 }, { at: [5, 0.5], o: -0.35 }],
    jumps: [{ at: [4, 0.55] }],
  },
];
export const COURSE_IDS = COURSES.map((c) => c.id);
export const courseById = (id) => COURSES.find((c) => c.id === id) ?? null;
/** The courses' version: a lap is judged on the course as it stands (a change to a layout throws the old board out). */
export const COURSES_VERSION = 1;
export const GATES = 12;
/** A lap faster than this average (m/s) is no car's on these courses (the tests drive every car round each one). */
export const LAP_FLOOR_V = 62;

const BUILT = new Map();
/** A course, built (once): its track, and where everything on it stands. */
export function courseOf(id) {
  if (BUILT.has(id)) return BUILT.get(id);
  const def = courseById(id);
  if (!def) return null;
  const { points, edges } = rounded(def.corners, def.start ?? 0.5);
  const T = buildLoop(points, { id: def.id, name: def.name, width: def.width, wall: 1, slab: 1, step: 2, bankK: 5, bankMax: 0.07, gates: GATES, laps: 3 });
  const half = T.half, L = T.length, f = {};
  /** s and the frame at straight `e`'s fraction `t`. */
  const atEdge = ([e, t]) => {
    const E = edges[e], x = E.a[0] + (E.b[0] - E.a[0]) * t, z = E.a[1] + (E.b[1] - E.a[1]) * t;
    return T.nearest(x, z, -1, {}).s;
  };
  const place = (s, o) => {
    T.at(s, f);
    const off = o * half;
    return { s, off, x: f.x + f.rx * off, z: f.z + f.rz * off, y: f.y + off * Math.tan(f.bank), yaw: f.yaw };
  };
  const obstacles = [];
  for (const g of def.obstacles ?? []) for (const o of g.o) obstacles.push({ i: obstacles.length, k: g.k, ...place(atEdge(g.at), o), ...OBSTACLES[g.k] });
  obstacles.sort((a, b) => a.s - b.s).forEach((o, i) => (o.i = i));
  const zones = (def.zones ?? []).map((z) => {
    const s = atEdge(z.at);
    return { k: z.k, s0: s - z.len / 2, s1: s + z.len / 2, o0: z.o[0] * half, o1: z.o[1] * half, ...ZONES[z.k] };
  });
  const pads = (def.pads ?? []).map((p) => ({ ...place(atEdge(p.at), p.o), len: PAD.len, w: PAD.w * half * 2 }));
  const jumps = (def.jumps ?? []).map((j) => ({ s: atEdge(j.at), log: Boolean(j.log), bridge: Boolean(j.bridge) }));
  const extra = {};
  if (def.tunnel) extra.tunnel = { s: atEdge(def.tunnel.at), len: def.tunnel.len };
  if (def.arch) extra.arch = { s: atEdge(def.arch.at) };
  const K = { id: def.id, def, T, edges, obstacles, zones, pads, jumps, ...extra, laps: 3, minLapMs: Math.floor((L / LAP_FLOOR_V) * 1000), minSectorMs: Math.floor((L / GATES / (CAR_VMAX + 8)) * 1000 * 0.98) };
  BUILT.set(id, K);
  return K;
}

const inS = (s, s0, s1, L) => {
  const a = ((s - s0) % L + L) % L, b = ((s1 - s0) % L + L) % L;
  return a <= b;
};
/** Forward round the track from s0 to s1 (m, −L/2 … L/2). */
export const ds = (s0, s1, L) => {
  const d = (((s1 - s0) % L) + L) % L;
  return d > L / 2 ? d - L : d;
};

/**
 * What the course does to car c after its physics step (dt s; sBefore its s before the step; knocked: a Set of the
 * obstacles this screen has knocked aside): its zones (slip, drag, a splash), a pad's nitro (c.padT: the caller holds
 * the boost on while it lasts), a jump's launch, the obstacles (bounce off a solid one, knock a light one away).
 */
export function courseStep(K, c, dt, sBefore, knocked = null) {
  const T = K.T, L = T.length, ev = [], s = c.s ?? 0, off = c.off ?? 0;
  if (c.padT > 0) c.padT -= dt;
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), u = c.vx * fx + c.vz * fz;
  if (!c.air) {
    for (const z of K.zones) {
      if (!inS(s, z.s0, z.s1, L) || off < z.o0 || off > z.o1) continue;
      if (z.slip) c.slipT = Math.max(c.slipT ?? 0, 0.12);
      if (z.drag) {
        const k = Math.max(0, 1 - z.drag * dt);
        (c.vx *= k), (c.vz *= k);
      }
      if (z.splash && Math.abs(u) > 8 && !c.wet) ev.push({ type: "splash", u });
      c.wet = z.splash ? 0.4 : c.wet;
    }
    if (c.wet > 0) c.wet -= dt;
    for (const p of K.pads)
      if (Math.abs(ds(p.s, s, L)) < p.len / 2 && Math.abs(off - p.off) < p.w / 2 && !(c.padT > 0.6)) (c.padT = PAD.s), ev.push({ type: "pad" });
    // a jump: across its line going round at speed, into the air
    for (const j of K.jumps) {
      const a = ds(j.s, sBefore ?? s, L), b = ds(j.s, s, L);
      if (a < 0 && b >= 0 && b < 20 && u > JUMP.minU) {
        c.air = true;
        c.vy = Math.min(JUMP.vyMax, u * JUMP.k * (j.log ? 0.7 : 1));
        c.y += 0.4;
        ev.push({ type: "jump", vy: c.vy });
      }
    }
  }
  // the obstacles near it (they're in order round the track)
  const S = c.spec, hl = (S?.look?.L ?? 4.5) / 2, hw = (S?.look?.W ?? 2) / 2;
  for (const o of K.obstacles) {
    if (Math.abs(ds(o.s, s, L)) > 8 || (knocked && knocked.has(o.i))) continue;
    if (c.air && c.y > o.y + o.h) continue;
    // the car's nearest point to it: along its middle, its width either side
    const dx = o.x - c.x, dz = o.z - c.z, along = clamp(dx * fx + dz * fz, -hl + hw, hl - hw);
    const px = c.x + fx * along, pz = c.z + fz * along, ex = o.x - px, ez = o.z - pz, d = Math.hypot(ex, ez), R = o.r + hw * 0.92;
    if (d >= R) continue;
    const nx = d > 1e-4 ? ex / d : fx, nz = d > 1e-4 ? ez / d : fz, vn = c.vx * nx + c.vz * nz;
    if (!o.solid) {
      knocked?.add(o.i);
      (c.vx *= o.keep), (c.vz *= o.keep);
      ev.push({ type: "knock", i: o.i, k: o.k, v: Math.hypot(c.vx, c.vz), nx, nz });
      continue;
    }
    // a solid one: out of it, and the bounce off it
    (c.x -= nx * (R - d)), (c.z -= nz * (R - d));
    if (vn > 0) {
      (c.vx -= nx * vn * 1.35), (c.vz -= nz * vn * 1.35);
      c.r = (c.r ?? 0) * 0.5 + clamp((along / hl) * vn * 0.12, -2, 2) * (fx * nz - fz * nx > 0 ? 1 : -1);
      if (vn > 1) ev.push({ type: "hit", i: o.i, k: o.k, impact: vn });
    }
  }
  return ev;
}

/** A course as the lobby lists it. */
export const courseCard = (c) => ({ id: c.id, name: c.name, place: c.place, emoji: c.emoji, blurb: c.blurb, theme: c.theme });
