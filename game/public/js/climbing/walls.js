// The ten places you climb in Send Climbing (UNIVERSE.md §4 "Send Climbing"), and a race's rules: pure data and maths (no
// three.js, no DOM), read by the page, the server (game/meta/climbing.mjs) and the tests. Every place is made up for
// Sendy's world.
//
// A wall stands on the plane z = 0, its climbers on the +z side: `a` meters across (0 the middle, to their right), `y`
// meters up from the mats, `out(a, y)` how far its face stands out there. wallOf(id) answers what engine/climbflow.js
// asks of a wall (k, grab, steep, hold, lip, floor), so your page, everyone else's and the server climb the same rock.
//
// How a wall is laid out (`route`, foot to top): sections one over the other, each { h: m high, kind, … }
//   face    open rock with smooth patches to go round: n of them, r m wide at most
//   gap     a smooth band right across, `g` m high: leap it, or find a door (`doors` of them) and climb through
//   ribs    lanes to hold between smooth streaks: n lanes, w m wide, that swing over and back by `sway` m
//   ladder  shelves of big holds, `g` m of nothing between them: leap, leap, leap
// Over it all run its lines: `lines` ways up on the biggest holds (chalked white), which wander round the smooth parts.
import { hash2, lehmer as rngOf, pin, seedOf, smooth } from "../helpers.js";

export const WALLS_VERSION = 1;
export const WALLS = [
  {
    id: "arena", name: "Lime Light Arena", emoji: "🏟️", level: 1, W: 24, H: 62, lean: 2, base: 0.78, lines: 3,
    blurb: "A tower of bright holds under the floodlights. Big grips, a loud crowd: the place to learn.",
    route: [{ h: 13, kind: "face", n: 4, r: 1.5 }, { h: 5, kind: "gap", g: 1.3, doors: 4 }, { h: 14, kind: "ribs", n: 4, w: 3, sway: 1.4 }, { h: 8, kind: "ladder", g: 1.2 }, { h: 14, kind: "face", n: 6, r: 1.7 }, { h: 8, kind: "ribs", n: 5, w: 2.6, sway: 0.8 }],
    bumps: [{ y: 24, h: 5, d: 0.9 }, { y: 48, h: 6, d: 1.2 }], rough: 0.05, hazard: null,
  },
  {
    id: "canyon", name: "Ember Canyon", emoji: "🏜️", level: 2, W: 28, H: 84, lean: -3, base: 0.7, lines: 3,
    blurb: "Red sandstone at sundown. Follow the chalk, and watch for what the wind shakes loose.",
    route: [{ h: 16, kind: "face", n: 6, r: 1.9 }, { h: 6, kind: "gap", g: 1.6, doors: 3 }, { h: 18, kind: "ribs", n: 4, w: 2.8, sway: 2 }, { h: 14, kind: "face", n: 8, r: 2 }, { h: 6, kind: "gap", g: 1.8, doors: 2 }, { h: 12, kind: "face", n: 6, r: 1.8 }, { h: 12, kind: "ribs", n: 5, w: 2.4, sway: 1.2 }],
    bumps: [{ y: 22, h: 3.4, d: 1.1 }, { y: 41, h: 4, d: 1.3 }, { y: 60, h: 3, d: 1 }], beds: 0.35, rough: 0.35, hazard: { kind: "fall", what: "rock", every: 2.6, r: 0.62, v: 12 },
  },
  {
    id: "seacliff", name: "Blowhole Cliffs", emoji: "🌊", level: 2, W: 28, H: 86, lean: 1, base: 0.72, lines: 3,
    blurb: "White cliffs over a warm lagoon. The sea shoots out of the holes: time your way past.",
    route: [{ h: 14, kind: "ribs", n: 5, w: 2.6, sway: 1 }, { h: 14, kind: "face", n: 6, r: 2 }, { h: 6, kind: "gap", g: 1.7, doors: 3 }, { h: 20, kind: "face", n: 9, r: 2 }, { h: 9, kind: "ladder", g: 1.3 }, { h: 12, kind: "ribs", n: 4, w: 2.8, sway: 1.8 }, { h: 11, kind: "face", n: 5, r: 1.7 }],
    bumps: [{ y: 30, h: 5, d: 1.5 }, { y: 56, h: 4, d: 1.2 }, { y: 74, h: 4, d: 0.9 }], rough: 0.4, hazard: { kind: "jet", what: "water", n: 9, every: 4.6, on: 1.3, r: 1.15 },
  },
  {
    id: "temple", name: "Temple of Vines", emoji: "🛕", level: 2, W: 26, H: 82, lean: 0, base: 0.68, lines: 4,
    blurb: "A lost temple the jungle took back. The vines are quick; the old stones aren't all fixed on.",
    route: [{ h: 12, kind: "ribs", n: 4, w: 2.8, sway: 0 }, { h: 6, kind: "gap", g: 1.5, doors: 3 }, { h: 16, kind: "ribs", n: 5, w: 2.4, sway: 0.6 }, { h: 10, kind: "ladder", g: 1.4 }, { h: 14, kind: "face", n: 8, r: 1.6 }, { h: 6, kind: "gap", g: 1.8, doors: 2 }, { h: 18, kind: "ribs", n: 4, w: 2.6, sway: 1 }],
    bumps: [{ y: 18, h: 1.4, d: 0.8 }, { y: 44, h: 1.4, d: 0.8 }, { y: 64, h: 1.4, d: 0.8 }], square: 2.6, rough: 0.12, hazard: { kind: "fall", what: "block", every: 2.9, r: 0.72, v: 11 },
  },
  {
    id: "icefall", name: "The Big Freeze", emoji: "🧊", level: 3, W: 26, H: 92, lean: -1, base: 0.62, lines: 3,
    blurb: "A waterfall, stopped mid-roar. Climb the white ice, leap the blue, mind the icicles.",
    route: [{ h: 15, kind: "ribs", n: 4, w: 2.6, sway: 1.6 }, { h: 6, kind: "gap", g: 1.8, doors: 2 }, { h: 17, kind: "face", n: 9, r: 2 }, { h: 14, kind: "ribs", n: 4, w: 2.2, sway: 1.8 }, { h: 7, kind: "gap", g: 2, doors: 2 }, { h: 18, kind: "face", n: 9, r: 1.9 }, { h: 15, kind: "ribs", n: 5, w: 2.2, sway: 1.2 }],
    bumps: [{ y: 20, h: 4, d: 1.4 }, { y: 52, h: 5, d: 1.8 }, { y: 78, h: 4, d: 1.2 }], flutes: 0.55, rough: 0.12, hazard: { kind: "fall", what: "icicle", every: 2.1, r: 0.5, v: 15 },
  },
  {
    id: "granite", name: "Old Gray Giant", emoji: "⛰️", level: 3, W: 30, H: 118, lean: -2, base: 0.6, lines: 3,
    blurb: "A giant at first light, and the longest climb this side of the Moon. When the wind blows, hold tight.",
    route: [{ h: 20, kind: "ribs", n: 4, w: 2.4, sway: 2.2 }, { h: 7, kind: "gap", g: 1.9, doors: 2 }, { h: 20, kind: "face", n: 10, r: 2.1 }, { h: 10, kind: "ladder", g: 1.5 }, { h: 20, kind: "ribs", n: 3, w: 2.4, sway: 2.6 }, { h: 7, kind: "gap", g: 2, doors: 1 }, { h: 18, kind: "face", n: 10, r: 2 }, { h: 16, kind: "ribs", n: 4, w: 2.4, sway: 1.6 }],
    bumps: [{ y: 26, h: 5, d: 1.2 }, { y: 57, h: 5, d: 1.7 }, { y: 84, h: 5, d: 1.4 }], rough: 0.3, hazard: { kind: "gust", what: "wind", every: 9, on: 2.1, k: 1 },
  },
  {
    id: "skyline", name: "Neon Heights", emoji: "🌃", level: 3, W: 24, H: 104, lean: 0, base: 0.66, lines: 3,
    blurb: "Straight up the tallest tower in town at midnight. Ledges to grab, glass to leap, wind to ride out.",
    route: [{ h: 12, kind: "ladder", g: 1.4 }, { h: 20, kind: "ribs", n: 5, w: 2, sway: 0 }, { h: 14, kind: "ladder", g: 1.6 }, { h: 18, kind: "ribs", n: 4, w: 2.2, sway: 0 }, { h: 7, kind: "gap", g: 2, doors: 2 }, { h: 14, kind: "ribs", n: 5, w: 2, sway: 0 }, { h: 19, kind: "ladder", g: 1.5 }],
    bumps: [{ y: 33, h: 1.2, d: 0.7 }, { y: 66, h: 1.2, d: 0.7 }], square: 3.4, rough: 0, hazard: { kind: "gust", what: "wind", every: 7.5, on: 1.8, k: 1.15 },
  },
  {
    id: "volcano", name: "Furnace Face", emoji: "🌋", level: 4, W: 28, H: 96, lean: 2, base: 0.62, lines: 3,
    blurb: "Black columns over a lake of fire. Steam blows from the vents, so climb between breaths.",
    route: [{ h: 16, kind: "ribs", n: 5, w: 2, sway: 0.8 }, { h: 7, kind: "gap", g: 2, doors: 2 }, { h: 18, kind: "face", n: 11, r: 2 }, { h: 12, kind: "ladder", g: 1.6 }, { h: 18, kind: "ribs", n: 4, w: 2, sway: 2 }, { h: 7, kind: "gap", g: 2.1, doors: 1 }, { h: 18, kind: "face", n: 10, r: 2 }],
    bumps: [{ y: 23, h: 4, d: 1.6 }, { y: 53, h: 4, d: 1.6 }, { y: 78, h: 5, d: 1.8 }], columns: 0.5, rough: 0.16, hazard: { kind: "jet", what: "steam", n: 13, every: 4.2, on: 1.5, r: 1.2 },
  },
  {
    id: "crystal", name: "Crystal Hollow", emoji: "💎", level: 5, W: 26, H: 80, lean: 9, base: 0.66, lines: 3,
    blurb: "Out of the dark, up a cave that leans over you. Every crystal sings; some of them let go.",
    route: [{ h: 13, kind: "face", n: 7, r: 1.8 }, { h: 6, kind: "gap", g: 1.8, doors: 2 }, { h: 14, kind: "ribs", n: 4, w: 2.2, sway: 1.8 }, { h: 12, kind: "ladder", g: 1.6 }, { h: 14, kind: "face", n: 9, r: 1.9 }, { h: 7, kind: "gap", g: 2.1, doors: 1 }, { h: 14, kind: "ribs", n: 4, w: 2.2, sway: 1.6 }],
    bumps: [{ y: 19, h: 4, d: 1.4 }, { y: 45, h: 5, d: 1.8 }, { y: 66, h: 4, d: 1.4 }], rough: 0.5, hazard: { kind: "fall", what: "shard", every: 1.9, r: 0.55, v: 13 },
  },
  {
    id: "moon", name: "Crater's Edge", emoji: "🌙", level: 4, W: 34, H: 150, lean: 0, base: 0.62, lines: 3, g: 0.3, spring: 1.95,
    blurb: "A hundred and fifty meters of Moon. You weigh nothing, so don't climb it: fly it.",
    route: [{ h: 18, kind: "face", n: 8, r: 2.4 }, { h: 9, kind: "gap", g: 3.4, doors: 1 }, { h: 26, kind: "ladder", g: 3 }, { h: 20, kind: "ribs", n: 4, w: 2.6, sway: 3 }, { h: 9, kind: "gap", g: 3.7, doors: 0 }, { h: 30, kind: "ladder", g: 3.2 }, { h: 20, kind: "face", n: 10, r: 2.6 }, { h: 18, kind: "ladder", g: 2.8 }],
    bumps: [{ y: 24, h: 6, d: 1.6 }, { y: 82, h: 7, d: 2.2 }, { y: 124, h: 6, d: 1.6 }], rough: 0.45, hazard: { kind: "fall", what: "meteor", every: 2.4, r: 0.66, v: 9 },
  },
];
export const WALL_IDS = WALLS.map((w) => w.id);
export const specOf = (id) => WALLS.find((w) => w.id === id) ?? WALLS[0];
/** What a list shows of a place. */
export const wallCard = (w) => ({ id: w.id, name: w.name, emoji: w.emoji, level: w.level, blurb: w.blurb, H: w.H });
export const LEVEL_NAMES = ["", "Easy", "Friendly", "Solid", "Steep", "Wild"];

/** A race's rules: how many climb, the count, how long it runs at most (s; whoever isn't up yet is placed by height). */
export const RULES = { slots: 8, countMs: 3000, placeMs: 2600, limit: 240, tail: 75 }; // (tail: s the rest have once the first player's up)
/** Where climber `slot` starts: two meters and a bit apart, from the middle out. */
export const startAt = (slot) => ((slot & 1 ? 1 : -1) * (Math.floor(slot / 2) + 0.5)) * 2.3;
/** The colors a climber's rope and harness can have. */
export const KIT_COLORS = ["#9ee81f", "#ffffff", "#36d1ff", "#ffb300", "#ff7a3d", "#a78bff"];
export const cleanKit = (k) => ({ color: Number.isInteger(k?.color) && k.color >= 0 && k.color < KIT_COLORS.length ? k.color : 0 });

// --- a wall, worked out ---------------------------------------------------------------------------------------------------
export const CELL = 0.15; // m, the map of what holds
const HOLD = 0.56; // m between holds, about
const made = new Map();
export function wallOf(id) {
  const S = specOf(id);
  if (!made.has(S.id)) made.set(S.id, build(S));
  return made.get(S.id);
}
/** Value noise of a wall's own (0 … 1). */
function noiseOf(seed) {
  const h = (i, j) => { let v = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + seed) | 0; v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
  };
}
function build(S) {
  const { W, H } = S, half = W / 2, seed = seedOf(S.id), rnd = rngOf(seed % 2147483646 || 7), R = (a, b) => a + (b - a) * rnd(), n2 = noiseOf(seed);
  const fbm = (x, y) => n2(x, y) * 0.55 + n2(x * 2.1 + 9, y * 2.1 + 4) * 0.3 + n2(x * 4.3 + 3, y * 4.3 + 7) * 0.15;

  // --- the smooth parts, section by section -----------------------------------------------------------------------------
  const blanks = []; // (a, y) → is it smooth there?
  const doors = [], shelves = [], lanes = [];
  let y0 = 0;
  const sections = S.route.map((q) => ((q = { ...q, y0, y1: y0 + q.h }), (y0 = q.y1), q));
  for (const q of sections) {
    if (q.kind === "face") {
      const list = [];
      for (let k = 0, tries = 0; k < q.n && tries < 300; tries++) {
        const rx = R(0.45, 1) * q.r, ry = rx * R(0.55, 1.1), a = R(-half + 1, half - 1), y = R(q.y0 + ry + 0.4, q.y1 - ry - 0.4);
        if (y < 3.4 + ry || y - ry < q.y0 || y + ry > q.y1 || list.some((o) => Math.hypot((o.a - a) / (o.rx + rx + 1.5), (o.y - y) / (o.ry + ry + 1.2)) < 1)) continue;
        list.push({ a, y, rx, ry });
        k++;
      }
      blanks.push((a, y) => list.some((o) => { const u = (a - o.a) / o.rx, v = (y - o.y) / o.ry, d = u * u + v * v; return d < 1.3 && (d < 0.73 || Math.sqrt(d) < 1 + 0.28 * (fbm(a * 0.9, y * 0.9) - 0.5)); }));
    } else if (q.kind === "gap") {
      const at = q.y0 + (q.h - q.g) / 2, D = [];
      for (let k = 0; k < q.doors; k++) D.push(-half + (W * (k + 0.5 + R(-0.28, 0.28))) / q.doors);
      doors.push(...D.map((a) => ({ a, y: at + q.g / 2, w: 0.95 })));
      blanks.push((a, y) => {
        const w = 0.35 * (n2(a * 0.55, q.y0) - 0.5), k = pin((y - at - w) / q.g, -1, 2);
        return k > 0 && k < 1 && !D.some((d) => Math.abs(a - d) < 0.95 + 0.15 * Math.sin(y * 3));
      });
    } else if (q.kind === "ribs") {
      const step = W / q.n, turn = R(0, 6), ways = [...Array(q.n).keys()].map((k) => (y) => -half + step * (k + 0.5) + q.sway * Math.sin((y - q.y0) * 0.42 + turn + k * 0.7) * smooth(0, 3, y - q.y0) * smooth(0, 3, q.y1 - y));
      lanes.push({ ...q, ways });
      const lead = 1.5; // (a strip of open rock under and over it, to pick your lane)
      blanks.push((a, y) => y > q.y0 + lead && y < q.y1 - lead && !ways.some((f) => Math.abs(a - f(y)) < q.w / 2 + 0.16 * (n2(y * 1.7, a * 0.3) - 0.5)));
    } else if (q.kind === "ladder") {
      const shelf = Math.min(1.5, Math.max(0.95, q.g * 0.6)), n = Math.max(1, Math.floor(q.h / (q.g + shelf))), step = q.h / n;
      for (let k = 0; k < n; k++) shelves.push({ y: q.y0 + step * k + (step - q.g) / 2, h: step - q.g });
      blanks.push((a, y) => { const p = (((y - q.y0) % step) + step) % step; return Math.abs(p - (step - q.g) - q.g / 2) < q.g / 2; });
    }
  }
  const smoothAt = (a, y) => { for (let i = 0; i < sections.length; i++) if (y >= sections[i].y0 && y < sections[i].y1) return blanks[i](a, y); return false; };

  // --- the map: 0 nothing to hold … 255 the biggest holds --------------------------------------------------------------------
  const nx = Math.ceil(W / CELL), ny = Math.ceil((H + 0.6) / CELL), map = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = -half + (i + 0.5) * CELL, y = (j + 0.5) * CELL;
      if (y > 2.6 && y < H - 1.6 && smoothAt(a, y)) continue;
      map[j * nx + i] = Math.round(255 * pin(S.base + 0.3 * (fbm(a * 0.35, y * 0.3) - 0.5), 0.3, 0.92));
    }
  const cellAt = (a, y) => { const i = Math.floor((a + half) / CELL), j = Math.floor(y / CELL); return i < 0 || i >= nx || j < 0 ? 0 : j >= ny ? 0 : map[j * nx + i]; };

  // --- its lines: the chalked ways, on the biggest holds. Each is the cheapest way up from its own start (a leap costs), and
  // the next keeps clear of the ones before, so they're different climbs
  const LX = 0.6, gx = Math.floor((W - 1) / LX), gy = Math.floor((H - 0.4) / LX), A = (i) => -half + 0.5 + (i + 0.5) * LX, Y = (j) => (j + 0.5) * LX, taken = new Float32Array(gx * gy);
  const lines = [];
  for (let L = 0; L < S.lines; L++) {
    const cost = new Float32Array(gx * gy).fill(Infinity), from = new Int32Array(gx * gy).fill(-1), s0 = Math.round(((L + 0.5) / S.lines) * gx + R(-1.5, 1.5));
    for (let i = 0; i < gx; i++) cost[i] = Math.abs(i - s0) * 0.9;
    const G = Math.max(1, Math.ceil(Math.max(...S.route.map((q) => q.g ?? 0), 0.6) / LX) + 1), wander = noiseOf(seed + 71 * (L + 1));
    for (let j = 1; j < gy; j++) {
      for (let i = 0; i < gx; i++) {
        if (!cellAt(A(i), Y(j))) continue;
        const own = 0.5 + 0.9 * wander(i * 0.16, j * 0.1) + taken[j * gx + i];
        for (let d = -1; d <= 1; d++) { const p = (j - 1) * gx + i + d; if (i + d < 0 || i + d >= gx || !(cost[p] < Infinity)) continue; const c = cost[p] + own * (d ? 1.35 : 1); if (c < cost[j * gx + i]) (cost[j * gx + i] = c), (from[j * gx + i] = p); }
        // over a smooth band: a leap, straight or a little aside
        for (let k = 2; k <= G; k++) if (j - k >= 0) for (let d = -1; d <= 1; d++) { const p = (j - k) * gx + i + d; if (i + d < 0 || i + d >= gx || !(cost[p] < Infinity) || cellAt(A(i), Y(j - 1))) continue; const c = cost[p] + own * k + 2.6 + 0.5 * Math.abs(d); if (c < cost[j * gx + i]) (cost[j * gx + i] = c), (from[j * gx + i] = p); }
      }
      // (and a step along each row, both ways)
      for (const [s, e, d] of [[1, gx, -1], [gx - 2, -1, 1]]) for (let i = s; i !== e; i -= d) { const q = j * gx + i, p = q + d; if (!cellAt(A(i), Y(j))) continue; const c = cost[p] + 1.1 * (0.6 + 0.6 * wander(i * 0.16, j * 0.1)) + taken[q] * 0.5; if (c < cost[q]) (cost[q] = c), (from[q] = p); }
    }
    let end = 0;
    for (let i = 0; i < gx; i++) if (cost[(gy - 1) * gx + i] < cost[(gy - 1) * gx + end]) end = i;
    const pts = [];
    for (let p = (gy - 1) * gx + end; p >= 0; p = from[p]) {
      const i = p % gx, j = (p / gx) | 0;
      pts.push([A(i), Y(j)]);
      for (let dj = -2; dj <= 2; dj++) for (let di = -5; di <= 5; di++) { const x = i + di, y = j + dj; if (x >= 0 && x < gx && y >= 0 && y < gy) taken[y * gx + x] = Math.max(taken[y * gx + x], 1.5 * (1 - Math.abs(di) / 6)); }
      if (from[p] < 0) break;
    }
    pts.reverse();
    // (eased, so it reads as a way up and not as steps; a leap left as it is)
    const soft = pts.map((p, k) => { let a = 0, y = 0, n = 0; for (const s of [-1, 1]) for (let d = s < 0 ? 0 : 1, was = p; d <= 2; d++) { const q = pts[k + d * s]; if (!q || Math.abs(q[1] - was[1]) > LX * 1.5) break; (was = q), (a += q[0]), (y += q[1]), n++; } return [a / n, y / n]; });
    lines.push(soft);
  }
  const near = new Map(), NC = 2, keyOf = (a, y) => `${Math.floor(a / NC)},${Math.floor(y / NC)}`;
  lines.forEach((l, L) => { for (let k = 1; k < l.length; k++) { const s = [l[k - 1], l[k], L], ks = new Set(); for (const [a, y] of [s[0], s[1]]) for (const da of [-1, 1]) for (const dy of [-1, 1]) ks.add(keyOf(a + da, y + dy)); for (const q of ks) (near.get(q) ?? near.set(q, []).get(q)).push(s); } });
  /** How far (a, y) is from the nearest line (m; 9: far), and which it is. */
  const lineAt = (a, y) => {
    let d = 9, L = -1;
    for (const [p, q, n] of near.get(keyOf(a, y)) ?? []) {
      const dx = q[0] - p[0], dy = q[1] - p[1], t = pin(((a - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), e = Math.hypot(a - p[0] - dx * t, y - p[1] - dy * t);
      if (e < d) (d = e), (L = n);
    }
    return { d, line: L };
  };
  for (const l of lines) for (let k = 1; k < l.length; k++) {
    const [p, q] = [l[k - 1], l[k]], dx = q[0] - p[0], dy = q[1] - p[1], n2_ = dx * dx + dy * dy || 1, i0 = Math.floor((Math.min(p[0], q[0]) - 1.2 + half) / CELL), i1 = Math.ceil((Math.max(p[0], q[0]) + 1.2 + half) / CELL), j0 = Math.floor((Math.min(p[1], q[1]) - 1.2) / CELL), j1 = Math.ceil((Math.max(p[1], q[1]) + 1.2) / CELL);
    for (let j = Math.max(0, j0); j < Math.min(ny, j1); j++) for (let i = Math.max(0, i0); i < Math.min(nx, i1); i++) {
      const c = j * nx + i;
      if (!map[c]) continue;
      const a = -half + (i + 0.5) * CELL, y = (j + 0.5) * CELL, t = pin(((a - p[0]) * dx + (y - p[1]) * dy) / n2_, 0, 1), d = Math.hypot(a - p[0] - dx * t, y - p[1] - dy * t);
      if (d < 1.15) map[c] = Math.max(map[c], Math.round(255 * (1 - 0.18 * smooth(0.55, 1.15, d))));
    }
  }

  // --- its shape: how far the face stands out (m) -------------------------------------------------------------------------------
  const tan = Math.tan((S.lean * Math.PI) / 180), bow = 1 / (2 * 95);
  function out(a, y) {
    const v = pin(y, -2, H + 1);
    let z = v * tan - a * a * bow;
    for (const b of S.bumps) { const e = (v - b.y - 1.1 * (n2(a * 0.16, b.y) - 0.5) * (S.square ? 0 : 2)) / b.h; z += b.d * smooth(-1, 0.1, e) * (1 - smooth(0.15, 1, e)); } // (it swells out over you, then lies back)
    if (S.rough) z += S.rough * 2.4 * (fbm(a * 0.17 + 5, v * 0.13) - 0.5) + S.rough * 0.8 * (fbm(a * 0.6, v * 0.5 + 8) - 0.5);
    if (S.flutes) { const f = a * 0.85 + 1.6 * n2(a * 0.2, v * 0.05); z += S.flutes * (Math.abs(Math.sin(f * Math.PI * 0.5)) - 0.5) * (0.6 + 0.8 * n2(a * 0.3, v * 0.11)); }
    if (S.beds) z += S.beds * (n2(3, v * 0.42 + 0.5 * n2(a * 0.08, 2)) - 0.5);
    return z;
  }
  /** Its angle there (°): 90 plumb, more leans over you. */
  const steep = (a, y) => 90 + (Math.atan((out(a, y + 0.5) - out(a, y - 0.5))) * 180) / Math.PI;

  // --- its holds: one in each cell of a loose net, where there's something to hold ----------------------------------------------
  const holdIn = (i, j) => {
    const r = hash2(i + 911, j + (seed % 997)), s = hash2(j - 313, i + 57), a = (i + 0.5 + 0.62 * (r - 0.5)) * HOLD, y = (j + 0.5 + 0.62 * (s - 0.5)) * HOLD, q = cellAt(a, y);
    return q && y > 0.25 && y < H - 0.12 ? { a, y, q: q / 255, r, s } : null;
  };
  function hold(a, y) {
    let best = null, bd = 1.2;
    const I = Math.floor(a / HOLD), J = Math.floor(y / HOLD);
    for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) { const h = holdIn(i, j), d = h ? Math.hypot(h.a - a, h.y - y) : 9; if (d < bd) (bd = d), (best = h); }
    return best;
  }
  /** Every hold from height y0 to y1: [{ a, y, q (0 … 1), r, s (its own dice) }]. */
  const holds = (from, to) => {
    const L = [];
    for (let j = Math.floor(from / HOLD); j < Math.ceil(to / HOLD); j++) for (let i = Math.floor(-half / HOLD); i <= Math.ceil(half / HOLD); i++) { const h = holdIn(i, j); if (h && h.y >= from && h.y < to) L.push(h); }
    return L;
  };
  // --- the chalk bags left on it: fresh arms on the go, a few across every so often -----------------------------------------------
  const chalk = [];
  for (let y = 14, k = 0; y < H - 10; y += 13.5) for (const l of lines) { const p = l.find((q) => q[1] >= y + ((k * 3.1) % 5)); k++; if (p && cellAt(p[0], p[1]) && chalk.every((c) => Math.hypot(c.a - p[0], c.y - p[1]) > 2.4)) chalk.push({ id: chalk.length, a: p[0], y: p[1] }); }
  // (the holes something can blow out of: by the lines, so a wait or a way round is a choice)
  const vents = [];
  if (S.hazard?.kind === "jet") for (let k = 0, t = 0; k < S.hazard.n && t < 400; t++) { const l = lines[k % lines.length], y = 8 + ((k + 0.5) / S.hazard.n) * (H - 16) + R(-2, 2), p = l.find((q) => q[1] >= y); if (!p) continue; const a = pin(p[0] + R(-0.8, 0.8), -half + 1.2, half - 1.2); if (!cellAt(a, y) || vents.some((v) => Math.hypot(v.a - a, v.y - y) < 4)) continue; vents.push({ id: k++, a, y, off: R(0, S.hazard.every) }); }

  return {
    ...S, spec: S, half, sections, doors, shelves, lanes, lines, chalk, vents, map, nx, ny,
    pace: 1.06, round: 1.8,
    k: () => 1,
    grab: (a, y) => cellAt(a, y) / 255,
    steep,
    hold,
    holds,
    lip: (a, u, v) => (u <= H && v >= H ? { y: H, top: true } : null),
    floor: () => 0,
    out, lineAt, noise: n2, fbm,
  };
}
