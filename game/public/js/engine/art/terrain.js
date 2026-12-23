// The world-map backdrop: a floating island in an ink-dark sea. Forge Peak's
// twin ice-capped peaks and stepped terraces in the centre-top, the Kingdom's
// castle hills to the west, Send Valley's river, fields and windmill to the
// east, roads between every building (from MAP.paths), trees, rocks, lamps,
// fences, clouds and birds. Across the strait to the south lies the Frontier's
// isle: rose sand and red mesas, cacti, wind pumps, a paved square, pink neon
// lamps, and four lit trestle bridges back to the main island. East, across the
// water from both, lies Send Town (SendRH.com's home): an ink isle with a gold
// neon rim and the site's lime grid on its paving, stone avenues, a park, the
// round plaza at its heart, planter trees, benches, stalls, billboards and lime
// lamps, and three lime-and-gold trestle bridges. North of the town, Sendling Isle
// is the same ink coast and gold rim, with the lime grid on a mint lawn.
// Day/dusk/night via `time` (0..1: 0 = midnight, 0.25 = dawn, 0.5 = noon, 0.75 = dusk).
//
//   drawTerrain({ width, height, time, roads = true, props = true }) → <svg>
//   tintOverlay({ width, height, time, strength }) → <g> to lay over buildings
//   phase(time) → { day, dusk, night } weights; REGION_TINTS; PROPS
import { INK, C, mat, lit, shd, mix, rng } from "./palette.js";
import { kit, r1, svgBounds } from "./kit.js";
import { MAP } from "./layout.js";
import { BUILDINGS } from "./buildings.js";

// ---------------------------------------------------------------- time of day
const ss = (a, b, t) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
export function phase(time = 0.5) {
  const t = ((time % 1) + 1) % 1;
  const day = ss(0.2, 0.32, t) * (1 - ss(0.68, 0.8, t));
  const night = Math.min(1, Math.max(0, 1 - ss(0.14, 0.26, t) + ss(0.76, 0.88, t)));
  const dusk = Math.max(0, 1 - day - night);
  const s = day + dusk + night || 1;
  return { day: day / s, dusk: dusk / s, night: night / s };
}
/** Per-phase tints: region colour washes, the ambient veil and the sea. */
export const REGION_TINTS = {
  day: {
    forge: { color: "#bfe8ff", alpha: 0.05 }, kingdom: { color: "#fff0c0", alpha: 0.05 }, valley: { color: "#f0ffc0", alpha: 0.04 }, frontier: { color: "#ffe0f0", alpha: 0.05 }, town: { color: "#f4ffd0", alpha: 0.04 },
    ambient: { color: "#000000", alpha: 0 }, sea: ["#0e4a47", "#03100d"], glow: 0.25,
  },
  dusk: {
    forge: { color: "#a45cff", alpha: 0.1 }, kingdom: { color: "#ff7a5a", alpha: 0.2 }, valley: { color: "#ff5fb0", alpha: 0.18 }, frontier: { color: "#ff4fb8", alpha: 0.22 }, town: { color: "#ffb340", alpha: 0.16 },
    ambient: { color: "#5a2a86", alpha: 0.3 }, sea: ["#2e2a58", "#07060f"], glow: 0.7,
  },
  night: {
    forge: { color: "#24145a", alpha: 0.12 }, kingdom: { color: "#101a5a", alpha: 0.3 }, valley: { color: "#06304a", alpha: 0.3 }, frontier: { color: "#2a0a4a", alpha: 0.3 }, town: { color: "#14280a", alpha: 0.2 },
    ambient: { color: "#060a26", alpha: 0.42 }, sea: ["#0b1d33", "#010304"], glow: 1,
  },
};
const blend = (w, f) => {
  const k = ["day", "dusk", "night"];
  let col = f(REGION_TINTS.day), a = w.day;
  for (const p of k.slice(1)) {
    if (w[p] <= 0) continue;
    col = mix(col, f(REGION_TINTS[p]), w[p] / (a + w[p]));
    a += w[p];
  }
  return col;
};
const blendN = (w, f) => f(REGION_TINTS.day) * w.day + f(REGION_TINTS.dusk) * w.dusk + f(REGION_TINTS.night) * w.night;

let N = 0;
/** Colour wash for the time of day; lay it over the buildings too so they sit in the same light. */
export function tintOverlay({ width = MAP.width, height = MAP.height, time = 0.5, strength = 1 } = {}) {
  const w = phase(time), id = "tt" + (++N).toString(36);
  const sx = width / MAP.width, sy = height / MAP.height;
  let s = `<g class="map-tint" pointer-events="none" transform="scale(${r1(sx * 1000) / 1000} ${r1(sy * 1000) / 1000})"><defs>`;
  // a region with no tint of its own (say, one added to the layout first) takes the Valley's rather than throwing
  const tint = (t, id) => t[id] ?? t.valley;
  const regs = MAP.regions.map((r) => ({ r, c: blend(w, (t) => tint(t, r.id).color), a: blendN(w, (t) => tint(t, r.id).alpha) * strength }));
  for (const { r, c } of regs) s += `<radialGradient id="${id}${r.id}"><stop offset="0" stop-color="${c}"/><stop offset=".45" stop-color="${c}" stop-opacity=".75"/><stop offset=".8" stop-color="${c}" stop-opacity=".25"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  s += `</defs>`;
  const amb = blend(w, (t) => t.ambient.color), aa = blendN(w, (t) => t.ambient.alpha) * strength;
  if (aa > 0.005) s += `<rect width="${MAP.width}" height="${MAP.height}" fill="${amb}" opacity="${aa.toFixed(3)}"/>`;
  for (const { r, a } of regs) {
    if (a < 0.005) continue;
    const [x0, y0, x1, y1] = r.bounds;
    s += `<ellipse cx="${(x0 + x1) / 2}" cy="${(y0 + y1) / 2}" rx="${(x1 - x0) * 0.9}" ry="${(y1 - y0) * 0.85}" fill="url(#${id}${r.id})" opacity="${a.toFixed(3)}"/>`;
  }
  return s + `</g>`;
}

// ---------------------------------------------------------------- geometry helpers
const P2 = (p) => r1(p[0]) + " " + r1(p[1]);
const dPts = (pts, close) => "M" + pts.map(P2).join("L") + (close ? "Z" : "");
/** Catmull-Rom spline through pts, sampled. */
function spline(pts, closed, per = 10) {
  const n = pts.length, out = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[closed ? (i + 2) % n : Math.min(n - 1, i + 2)];
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}
function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const pi = poly[i], pj = poly[j], yi = pi[1], yj = pj[1];
    if (yi > y !== yj > y && x < ((pj[0] - pi[0]) * (y - yi)) / (yj - yi) + pi[0]) c = !c;
  }
  return c;
}
function distToPolyline(x, y, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1], ax = p[0], ay = p[1];
    const dx = q[0] - ax, dy = q[1] - ay, L = dx * dx + dy * dy || 1;
    let t = ((x - ax) * dx + (y - ay) * dy) / L;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + t * dx - x, ey = ay + t * dy - y, e = ex * ex + ey * ey;
    if (e < d) d = e;
  }
  return Math.sqrt(d);
}

// ---------------------------------------------------------------- the land
const ISLAND = [
  [60, 470], [110, 300], [230, 190], [420, 140], [640, 150], [820, 112], [1000, 150], [1180, 96], [1500, 80], [1820, 96], [2050, 150],
  [2250, 112], [2480, 140], [2700, 120], [2870, 190], [2960, 330], [2985, 560], [2955, 760], [2990, 980], [2968, 1240], [2992, 1480],
  [2984, 1700], [2900, 1785], [2700, 1770], [2450, 1786], [2200, 1766], [1960, 1786], [1760, 1772], [1702, 1736], [1600, 1738], [1540, 1776],
  [1320, 1760], [1100, 1786], [860, 1766], [620, 1786], [380, 1760], [190, 1712], [90, 1600], [40, 1380], [78, 1180], [32, 960], [62, 760], [40, 600],
];
const TERRACES = [
  { cx: 1500, cy: 445, hw: 400, d: 128 },
  { cx: 1500, cy: 718, hw: 330, d: 112 },
  { cx: 1500, cy: 950, hw: 230, d: 92 },
];
const terracePts = ({ cx, cy, hw, d }) =>
  spline(
    Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2, j = 1 + 0.055 * Math.sin(i * 2.7 + cx * 0.01) + 0.03 * Math.cos(i * 5.1);
      const c = Math.cos(a), sn = Math.sin(a);
      const sq = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.7);
      return [cx + hw * sq(c) * j, cy + d * sq(sn) * j];
    }),
    true,
    6,
  );
// the rock massif under the terraces (Forge Peak's body)
const MASSIF = [[1030, 470], [1070, 620], [1130, 780], [1205, 905], [1262, 1010], [1380, 1066], [1500, 1082], [1620, 1066], [1738, 1010], [1795, 905], [1870, 780], [1925, 620], [1975, 470]];
const WINDMILL = [2520, 655];
// the Frontier's isle, south across the strait
const FISLE = [
  [150, 2060], [250, 1985], [430, 1955], [640, 1975], [860, 1945], [1080, 1970], [1300, 1940], [1520, 1972], [1740, 1948], [1960, 1978], [2180, 1946],
  [2400, 1972], [2620, 1950], [2810, 1985], [2915, 2080], [2950, 2260], [2925, 2430], [2955, 2600], [2880, 2730], [2650, 2768], [2400, 2748], [2150, 2772],
  [1900, 2752], [1650, 2775], [1400, 2752], [1150, 2772], [900, 2750], [650, 2772], [400, 2750], [210, 2690], [110, 2540], [75, 2360], [95, 2180],
];
const STRAIT = 1870; // south of this line is the Frontier (or the strait's water)
const PINK = "#ff7bd5";
// Send Town's isle, east across the water from the Valley and the Frontier
const TISLE = [
  [3150, 660], [3260, 612], [3420, 632], [3580, 592], [3740, 626], [3900, 602], [4030, 650], [4092, 780], [4070, 960], [4100, 1150], [4074, 1360],
  [4100, 1560], [4080, 1760], [4096, 1960], [4040, 2110], [3900, 2152], [3720, 2126], [3560, 2156], [3400, 2128], [3220, 2152], [3120, 2060],
  [3140, 1880], [3108, 1700], [3136, 1500], [3108, 1300], [3134, 1100], [3106, 900], [3122, 760],
];
const TISLE_C = spline(TISLE, true, 4);
const inTown = (x, y) => x > 3000 && inPoly(x, y, TISLE_C);
// Sendling Isle, in the water north of Send Town. Its own outline, so the older isles stay as they were.
const PISLE = [
  [3160, 150], [3300, 60], [3600, 40], [3900, 50], [4040, 130], [4080, 300], [4010, 460], [3780, 540], [3480, 550],
  [3240, 520], [3130, 380], [3130, 250],
];
const PISLE_C = spline(PISLE, true, 4);
const OLD_W = 3000; // the sea as it was before Send Town: the older isles' random scatter keeps this extent (and its look)
/** x of the river at height y. */
function riverX(y) {
  const r = MAP.river;
  if (y <= r[0][1]) return r[0][0];
  for (let i = 0; i < r.length - 1; i++) if (y <= r[i + 1][1]) return r[i][0] + ((r[i + 1][0] - r[i][0]) * (y - r[i][1])) / (r[i + 1][1] - r[i][1]);
  return r[r.length - 1][0];
}

// Every building's footprint box and name-label strip, for keeping props clear.
function zones() {
  const z = [];
  for (const [id, L] of Object.entries(MAP.locations)) {
    const B = BUILDINGS[id];
    if (!B) continue;
    const w = B.w * L.scale, h = B.h * L.scale, x = L.x - w * B.anchor[0], y = L.y - h * B.anchor[1];
    z.push([x + w * 0.12, y + h * 0.1, x + w * 0.88, y + h + 4]);
    const lw = B.name.length * 9 + 26;
    z.push([L.x - lw / 2, y + h - 6, L.x + lw / 2, y + h + 34]);
  }
  return z;
}
const inZones = (x, y, z, m = 0) => z.some(([a, b, c, d]) => x > a - m && x < c + m && y > b - m && y < d + m);

function roadCurve(a, b, i) {
  const A = MAP.locations[a], B = MAP.locations[b];
  const ax = A.x, ay = A.y + 8, bx = B.x, by = B.y + 8;
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
  const s = (i * 7919) % 3 === 0 ? -1 : 1;
  const cx = (ax + bx) / 2 - (dy / L) * L * 0.1 * s, cy = (ay + by) / 2 + (dx / L) * L * 0.1 * s;
  const pts = [];
  for (let j = 0; j <= 24; j++) {
    const t = j / 24, u = 1 - t;
    pts.push([u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by]);
  }
  return pts;
}
const regionOf = (x, y) => (inPoly(x, y, PISLE_C) ? "sendlings" : inTown(x, y) ? "town" : y > STRAIT ? "frontier" : inPoly(x, y, MASSIF) || (y < 480 && x > 1030 && x < 1975) ? "forge" : x > riverX(y) ? "valley" : "kingdom");
const frontierRoad = (a, b) => MAP.locations[a]?.region === "frontier" || MAP.locations[b]?.region === "frontier";
const townRoad = (a, b) => MAP.locations[a]?.region === "town" || MAP.locations[b]?.region === "town";
const sendlingRoad = (a, b) => MAP.locations[a]?.region === "sendlings" || MAP.locations[b]?.region === "sendlings";

// ---------------------------------------------------------------- prop art (drawn once, used many times)
function propKit(fn, seed = 3) {
  const k = kit({ seed });
  fn(k);
  return k;
}
function cottage(k, wall, roof, o = {}) {
  const wm = mat(wall, 0.18, 0.3), rm = mat(roof, 0.26, 0.36);
  const b = k.box(-9, -8, 0, 18, 16, 12, wm);
  k.win(b.L, 3, 4, 5, 5, { haloOp: 0.35 });
  k.flat(() => k.fq(b.L, 11, 0, 15, 8, C.woodD, { ns: true }));
  k.win(b.R, 5, 4, 5, 5, { haloOp: 0.35 });
  if (o.chimney) k.box(2, -6, 12, 4, 4, 12, mat("#b3abc2"));
  (o.alongY ? k.gableY : k.gableX)(-9, -8, 12, 18, 16, 10, rm, wm, { ov: 3, rows: [0.5] });
  if (o.chimney) k.box(1.5, -6.5, 22, 5, 5, 2, mat("#b3abc2"));
}
const VARIANTS = {
  cottageK: (k) => cottage(k, C.plaster, C.roofP, { chimney: true }),
  cottageK2: (k) => cottage(k, "#d9c49a", C.roofR, { alongY: true }),
  cottageV: (k) => cottage(k, C.plaster, C.roofT, { alongY: true, chimney: true }),
  cottageV2: (k) => cottage(k, "#f3e1c6", "#4f6fd0"),
  treeK: (k) => k.tree(0, 0, 0, 1.25, "round", "#3f8f3a"),
  treeK2: (k) => k.tree(0, 0, 0, 1.1, "round", "#2f7a3e"),
  pine: (k) => k.tree(0, 0, 0, 1.25, "pine", "#235c2c"),
  pine2: (k) => k.tree(0, 0, 0, 1.05, "pine", "#2d6b3a"),
  treeV: (k) => k.tree(0, 0, 0, 1.25, "round", "#6dbb3c"),
  treeV2: (k) => k.tree(0, 0, 0, 1.15, "round", "#8fcf3a"),
  blossom: (k) => k.tree(0, 0, 0, 1.15, "round", "#ee8fc0"),
  autumn: (k) => k.tree(0, 0, 0, 1.15, "round", "#e0a23a"),
  bush: (k) => k.bush(0, 0, 0, 7, "#4f9a3a"),
  rock: (k) => { k.rock(0, 0, 0, 8, "#9a94ad"); k.rock(9, 5, 0, 5, "#9a94ad"); },
  rockF: (k) => { k.rock(0, 0, 0, 9, "#56626e"); k.rock(-9, 6, 0, 5, "#56626e"); },
  crystal: (k) => crystal(k, C.dia),
  crystalL: (k) => crystal(k, C.lime2),
  lamp: (k) => k.lamp(0, 0, 0, { h: 26 }),
  fenceX: (k) => fence(k, 1, 0),
  fenceY: (k) => fence(k, 0, 1),
  bannerR: (k) => bannerPole(k, C.red),
  bannerP: (k) => bannerPole(k, C.purple),
  cloud: (k) => cloud(k),
  bird: (k) => bird(k),
  flowers: (k) => {
    for (const [x, y, c] of [[-4, 0, "#ff8fc6"], [3, -2, "#ffffff"], [0, 3, C.gold], [6, 2, "#ff8fc6"]]) k.circ(x, y - 2, 1.8, c, { sw: 0.8 });
  },
  // the Frontier
  cactus: (k) => cactus(k, 1, true),
  cactus2: (k) => cactus(k, 0.78, false),
  rockR: (k) => { k.rock(0, 0, 0, 8, "#c0705a"); k.rock(10, 5, 0, 5, "#c0705a"); },
  shrubF: (k) => k.bush(0, 0, 0, 6, "#a3a05a"),
  lampF: (k) => k.lamp(0, 0, 0, { h: 26, color: PINK }),
  shackF: (k) => shack(k, "#b47a4e", PINK),
  shackF2: (k) => shack(k, "#8fb3c4", "#45e5ff"),
  adobeF: (k) => adobeHouse(k),
  towerF: (k) => waterTower(k),
  signF: (k) => neonSign(k, PINK, 1),
  signF2: (k) => neonSign(k, "#45e5ff", -1),
  // Send Town
  treeT: (k) => planterTree(k, "#7fc23a"),
  treeT2: (k) => planterTree(k, "#a8d84a"),
  benchT: (k) => benchT(k),
  lampT: (k) => k.lamp(0, 0, 0, { h: 28, color: C.lime2 }),
  boardT: (k) => billboard(k, 0),
  boardT2: (k) => billboard(k, 1),
  stallT: (k) => stallT(k, C.lime2),
  stallT2: (k) => stallT(k, PINK),
};
// ---- Send Town's props
function planterTree(k, col) {
  const pm = mat("#2b3125", 0.2, 0.3);
  k.box(-6, -6, 0, 12, 12, 6, pm);
  k.flat(() => k.stroke([k.P(-6, 6, 6), k.P(6, 6, 6), k.P(6, -6, 6)], C.lime2, 1.4));
  k.tree(0, 0, 6, 1.05, "round", col);
}
function benchT(k) {
  const w = mat(C.woodL, 0.24, 0.36);
  k.box(-9, -2.5, 4, 18, 5, 2, w);
  for (const x of [-6, 6]) k.line([k.P(x, 0, 0), k.P(x, 0, 4)], INK, 1.6);
  k.box(-9, -2.5, 6, 18, 1.5, 6, w);
}
/** A neon billboard on two posts: a $SEND coin (v 0) or a heart (v 1) in a lime or pink frame. */
function billboard(k, v) {
  const F = (u, z) => k.P(-14 + u, 0, z);
  for (const u of [5, 23]) k.line([F(u, 0), F(u, 28)], C.ink3, 2.2);
  const q = [F(0, 28), F(28, 28), F(28, 48), F(0, 48)];
  k.poly(q, "#14170f", { sw: 1.4 });
  const col = v ? PINK : C.lime2, c = F(14, 38);
  k.flat(() => {
    k.poly(q, "none", { sc: col, sw: 4, op: 0.3 });
    k.poly(q, "none", { sc: col, sw: 1.6 });
    for (let i = 0; i < 3; i++) k.stroke([F(17, 42 - i * 4), F(25 - i * 2, 42 - i * 4)], "#9aa48c", 1.4);
  });
  if (v) k.path(`M${r1(c[0] - 6)} ${r1(c[1] + 1)}Q${r1(c[0] - 12)} ${r1(c[1] - 4)} ${r1(c[0] - 9)} ${r1(c[1] - 8)}Q${r1(c[0] - 7)} ${r1(c[1] - 11)} ${r1(c[0] - 4)} ${r1(c[1] - 7)}Q${r1(c[0] - 1)} ${r1(c[1] - 11)} ${r1(c[0] + 1)} ${r1(c[1] - 8)}Q${r1(c[0] + 4)} ${r1(c[1] - 4)} ${r1(c[0] - 6)} ${r1(c[1] + 1)}Z`, PINK, { sw: 1.1 });
  else k.sendCoin(c[0] - 5, c[1] - 4, 5);
}
function stallT(k, col) {
  const ct = k.box(-9, -6, 0, 18, 12, 9, mat("#f2efe2", 0.14, 0.28));
  k.flat(() => { for (let u = 1; u < 18; u += 4) k.fq(ct.L, u, 0.5, u + 2, 8.5, col, { ns: true, op: 0.55 }); });
  for (const [x, y] of [[-9, 6], [9, 6], [9, -6]]) k.line([k.P(x, y, 9), k.P(x, y, 20)], C.woodD, 1.6);
  const A = [k.P(-10, -7, 22), k.P(10, -7, 22), k.P(10, 9, 17), k.P(-10, 9, 17)];
  k.poly(A, col);
  const at = (i, t) => [A[i][0] + (A[i + 1][0] - A[i][0]) * t, A[i][1] + (A[i + 1][1] - A[i][1]) * t];
  k.flat(() => { for (let j = 0; j < 4; j += 2) { const t0 = j / 4, t1 = (j + 1) / 4, a = (t) => at(0, t), b = (t) => [A[3][0] + (A[2][0] - A[3][0]) * t, A[3][1] + (A[2][1] - A[3][1]) * t]; k.poly([a(t0), a(t1), b(t1), b(t0)], "#fff6e6", { ns: true }); } });
  k.poly([A[3], A[2], [A[2][0], A[2][1] + 2.6], [A[3][0], A[3][1] + 2.6]], shd(col, 0.3));
}
function neonSign(k, col, dir) {
  k.line([[0, 0], [0, -34]], C.woodD, 2.4);
  const y = -30, e = dir * 16;
  k.poly([[-dir * 3, y - 4], [e, y - 4], [e + dir * 6, y + 1.5], [e, y + 7], [-dir * 3, y + 7]], "#2a1d33");
  k.flat(() => {
    k.stroke([[-dir * 1, y + 1.5], [e - dir * 1, y + 1.5], [e + dir * 3, y + 1.5]], col, 6, { op: 0.3, cls: "anim-glow" });
    k.stroke([[-dir * 1, y + 1.5], [e + dir * 3, y + 1.5], [e - dir * 2, y - 1.5]], col, 2);
    k.stroke([[e + dir * 3, y + 1.5], [e - dir * 2, y + 4.5]], col, 2);
  });
  k.circ(0, -35, 2, C.gold);
}
function cactus(k, s, flower) {
  const m = mat("#4c9a5c", 0.3, 0.42);
  const cap = (x, y0, y1, w) => `M${r1(x - w)} ${r1(y0)}L${r1(x - w)} ${r1(y1 + w)}Q${r1(x - w)} ${r1(y1)} ${r1(x)} ${r1(y1)}Q${r1(x + w)} ${r1(y1)} ${r1(x + w)} ${r1(y1 + w)}L${r1(x + w)} ${r1(y0)}Z`;
  const part = (d, x, w) => k.shaded(d, m.l, () => {
    k.poly([[x + w * 0.2, -60 * s], [x + w + 3, -60 * s], [x + w + 3, 6], [x + w * 0.2, 6]], m.r, { ns: true });
    k.poly([[x - w * 0.62, -60 * s], [x - w * 0.3, -60 * s], [x - w * 0.3, 6], [x - w * 0.62, 6]], m.hi, { ns: true, op: 0.5 });
  });
  k.poly([[-3 * s, -10 * s], [-10 * s, -10 * s], [-10 * s, -15 * s], [-3 * s, -15 * s]], m.l);
  part(cap(-10 * s, -10 * s, -24 * s, 3 * s), -10 * s, 3 * s);
  k.poly([[3 * s, -15 * s], [10 * s, -15 * s], [10 * s, -20 * s], [3 * s, -20 * s]], m.r);
  part(cap(10 * s, -15 * s, -28 * s, 2.8 * s), 10 * s, 2.8 * s);
  part(cap(0, 1, -36 * s, 4.3 * s), 0, 4.3 * s);
  if (flower) k.circ(0, -36 * s - 1.6, 2.6, PINK, { sw: 1 });
}
function shack(k, wall, neon) {
  const wm = mat(wall, 0.2, 0.32);
  const b = k.box(-9, -8, 0, 18, 16, 11, wm);
  k.win(b.R, 5, 4, 6, 5, { glass: C.glass, haloOp: 0.35, plain: true });
  k.gableY(-9, -8, 11, 18, 16, 6, mat("#6a3f8c", 0.26, 0.36), wm, { ov: 2, rows: [] });
  const prof = [[-10, 0], [10, 0], [10, 15], [5, 15], [5, 19], [-5, 19], [-5, 15], [-10, 15]];
  k.prismY(prof, 8, 10, wm);
  k.poly([k.P(-2.5, 10, 0), k.P(2.5, 10, 0), k.P(2.5, 10, 8), k.P(-2.5, 10, 8)], C.woodD, { sw: 1.2 });
  k.flat(() => {
    k.stroke(prof.slice(2).map(([x, z]) => k.P(x, 10, z - 1.2)), neon, 3.5, { op: 0.3, cls: "anim-glow" });
    k.stroke(prof.slice(2).map(([x, z]) => k.P(x, 10, z - 1.2)), neon, 1.3);
  });
}
function adobeHouse(k) {
  const am = mat("#e8b48c", 0.18, 0.3);
  const b = k.box(-9, -8, 0, 18, 16, 10, am);
  k.box(-10, -9, 10, 20, 18, 2, am);
  k.box(-7, -6, 12, 9, 9, 5, am);
  k.flat(() => { for (const u of [3, 8, 13]) k.fq(b.L, u, 7.4, u + 1.6, 9, C.woodD, { ns: true }); });
  k.win(b.L, 2.5, 2.5, 4, 4, { haloOp: 0.35, plain: true });
  k.fq(b.L, 10.5, 0, 14.5, 6.5, C.woodD, { sw: 1.2 });
  k.win(b.R, 6, 3, 5, 4, { glass: "#45e5ff", haloOp: 0.35, plain: true });
}
function waterTower(k) {
  const leg = (x, y) => k.line([k.P(x, y, 0), k.P(x * 0.75, y * 0.75, 24)], C.woodD, 2.2);
  leg(-7, -7);
  leg(7, -7);
  leg(-7, 7);
  k.flat(() => {
    k.stroke([k.P(-7, 7, 2), k.P(5.3, 5.3, 22)], C.woodD, 1.2);
    k.stroke([k.P(7, 7, 2), k.P(-5.3, 5.3, 22)], C.woodD, 1.2);
  });
  leg(7, 7);
  k.cyl(0, 0, 24, 8.5, 13, mat("#b47a4e", 0.26, 0.36), { bands: [0.2, 0.8], bandColor: C.iron, bandW: 1.4 });
  k.cone(0, 0, 37, 9.5, 8, mat("#6a3f8c", 0.26, 0.36), { brim: 1 });
}
function windpump(k, part) {
  const H = 64;
  if (part === "wheel") return pumpWheel(k, [0, -H - 4]);
  k.box(-12, -4, 0, 16, 8, 6, mat("#9c604c", 0.24, 0.34));
  k.flat(() => { const t = k.P(-4, 4, 6); k.ell(t[0] - 2, t[1] - 3, 9, 3, "#3fb7d9", { ns: true }); });
  for (const sx of [-1, 1]) k.line([[sx * 10, 0], [sx * 2.5, -H]], C.woodD, 2.2);
  k.flat(() => {
    for (let y = 0; y > -H + 8; y -= 14) {
      const w0 = 10 - (7.5 * -y) / H, w1 = 10 - (7.5 * (-y + 14)) / H;
      k.stroke([[-w0, y], [w1, y - 14]], C.woodD, 1.2);
      k.stroke([[w0, y], [-w1, y - 14]], C.woodD, 1.2);
    }
  });
  const hub = [0, -H - 4];
  k.poly([[hub[0] + 2, hub[1] - 1], [hub[0] + 22, hub[1] - 5], [hub[0] + 24, hub[1] + 5], [hub[0] + 2, hub[1] + 2]], "#d84a6a");
  if (part === "body") return;
  k.g("anim-spin", () => pumpWheel(k, hub), { st: "animation-duration:6s" });
}
function pumpWheel(k, hub) {
  k.pivot(hub[0], hub[1], 18);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const p = (r, t) => [hub[0] + r * ca - t * sa, hub[1] + r * sa + t * ca];
    k.poly([p(5, -1.2), p(17, -2.6), p(17, 2.6), p(5, 1.2)], i % 2 ? "#f4ecdc" : PINK, { sw: 1.1 });
  }
  k.circ(hub[0], hub[1], 17, "none", { sc: C.woodD, sw: 1.6, nol: true });
  k.circ(hub[0], hub[1], 3.4, C.iron);
}
/** A flat-topped red sandstone butte (screen coords; base centre cx, cy). */
function mesa(k, cx, cy, rx, h) {
  const N = 18, top = [], base = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, j = 1 + 0.07 * Math.sin(i * 2.3 + cx * 0.01);
    top.push([cx + Math.cos(a) * rx * 0.74 * j, cy - h + Math.sin(a) * rx * 0.3 * j]);
    base.push([cx + Math.cos(a) * rx * j, cy + Math.sin(a) * rx * 0.42 * j]);
  }
  const half = N / 2, q = Math.round(N * 0.17);
  k.poly([...top.slice(0, half + 1), ...base.slice(0, half + 1).reverse()], "#c47a5c");
  k.flat(() => {
    k.poly([...top.slice(0, q + 1), ...base.slice(0, q + 1).reverse()], "#9c5446", { ns: true });
    for (const t of [0.34, 0.66]) k.stroke(top.slice(0, half + 1).map((p, i) => [p[0] + (base[i][0] - p[0]) * t, p[1] + (base[i][1] - p[1]) * t]), "#8e4a40", 2, { op: 0.6 });
  });
  k.poly(top, "#e3a27c");
  k.flat(() => k.ell(cx - rx * 0.2, cy - h - rx * 0.04, rx * 0.36, rx * 0.09, "#f3c49a", { ns: true, op: 0.75 }));
}
function crystal(k, col) {
  const m = mat(col, 0.35, 0.4);
  k.glow(0, -10, 18, 16, col, 0.55);
  for (const [dx, h, w] of [[-7, 16, 4], [7, 13, 3.6], [0, 24, 5]]) {
    k.poly([[dx - w, 0], [dx - w, -h + 4], [dx, -h - 2], [dx + w, -h + 4], [dx + w, 0], [dx, 2]], m.l);
    k.flat(() => k.poly([[dx, -h - 2], [dx + w, -h + 4], [dx + w, 0], [dx, 2]], m.r, { ns: true }));
    k.flat(() => k.poly([[dx - w + 1, -h + 4], [dx - 0.5, -h], [dx - 0.5, -h + 10], [dx - w + 1, -h + 12]], "#ffffff", { ns: true, op: 0.5 }));
  }
}
function fence(k, ux, uy) {
  const L = 30;
  const p = (t, z) => k.P(ux * t, uy * t, z);
  k.line([p(0, 9), p(L, 9)], C.woodL, 2);
  k.line([p(0, 4.5), p(L, 4.5)], C.woodL, 2);
  for (const t of [0, L / 2, L]) k.box(ux * t - 1.5, uy * t - 1.5, 0, 3, 3, 12, mat(C.woodL, 0.26, 0.36));
}
function bannerPole(k, col) {
  k.line([[0, 0], [0, -40]], C.woodD, 2.4);
  k.line([[-1, -36], [10, -36]], C.woodD, 1.8);
  k.g("anim-flag", () => {
    k.poly([[0, -35], [11, -35], [11, -16], [5.5, -20], [0, -16]], col);
    k.flat(() => k.circ(5.5, -28, 2.4, C.gold, { ns: true }));
  }, { st: "transform-origin:0% 0%" });
  k.circ(0, -41, 2.2, C.gold);
}
function cloud(k) {
  const m = { l: "#f6f3ff", r: "#cfc6ea" };
  const blobs = [[-26, 0, 16], [-8, -10, 20], [14, -6, 18], [30, 2, 13], [0, 4, 16]];
  for (const [x, y, r] of blobs) k.circ(x, y, r, m.l, { ns: true });
  k.flat(() => {
    k.path(`M-40 6Q0 22 42 6L42 12Q0 26 -40 12Z`, m.r, { ns: true, op: 0.9 });
    k.circ(-12, -16, 6, "#ffffff", { ns: true, op: 0.9 });
  });
}
function bird(k) {
  for (const [x, y, s] of [[0, 0, 1], [16, 6, 0.8], [-12, 8, 0.7]]) {
    k.stroke([[x - 7 * s, y - 3 * s], [x - 3 * s, y - 4 * s], [x, y], [x + 3 * s, y - 4 * s], [x + 7 * s, y - 3 * s]], INK, 2 * s);
  }
}
function windmill(k, part) {
  const st = mat("#f1e8d4", 0.18, 0.3);
  k.cyl(0, 0, 0, 13, 6, mat("#b3abc2"));
  // tapered tower
  const [bx, by] = k.P(0, 0, 6);
  const R0 = 15, R1 = 9, h = 66;
  k.shaded(`M${bx - R1} ${by - h}L${bx - R0} ${by}Q${bx} ${by + 8} ${bx + R0} ${by}L${bx + R1} ${by - h}Z`, st.l, () => {
    k.poly([[bx + 3, by - h - 10], [bx + 30, by - h - 10], [bx + 30, by + 20], [bx + 5, by + 20]], st.r, { ns: true });
  });
  k.path(`M${bx - 4} ${by + 2}L${bx - 4} ${by - 12}Q${bx} ${by - 17} ${bx + 4} ${by - 12}L${bx + 4} ${by + 3}Z`, C.woodD);
  k.glow(bx - 1, by - 36, 8, 9, C.gold, 0.6);
  k.path(`M${bx - 4} ${by - 30}L${bx - 4} ${by - 38}Q${bx - 1} ${by - 42} ${bx + 2} ${by - 38}L${bx + 2} ${by - 30}Z`, C.glass);
  k.path(`M${bx - 13} ${by - h + 2}Q${bx} ${by - h - 30} ${bx + 13} ${by - h + 2}Z`, C.roofR);
  const hub = [bx - 3, by - h - 4];
  if (part === "body") return;
  k.g("anim-spin", () => millBlades(k, hub), { st: "animation-duration:7s" });
}
/** The windmill's four sails about its hub (a pivot keeps the spin centred on the hub). */
function millBlades(k, hub) {
  k.pivot(hub[0], hub[1], 46);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4, ca = Math.cos(a), sa = Math.sin(a);
    const p = (r, t) => [hub[0] + r * ca - t * sa, hub[1] + r * sa + t * ca];
    k.line([hub, p(44, 0)], C.woodD, 2.2);
    k.poly([p(10, 1.5), p(44, 1.5), p(44, 9), p(10, 9)], "#fff6e0", { sw: 1.4 });
    k.flat(() => { for (const r of [18, 26, 34]) k.stroke([p(r, 1.5), p(r, 9)], C.woodD, 1); });
  }
  k.circ(hub[0], hub[1], 4, C.woodD);
}
/** The windmill's and wind pumps' hubs, relative to their ground point (for the living map's sails). */
const MILL_HUB = (() => { const [bx, by] = [0 - 0 - 0, 0 + 0 - 6]; return [bx - 3, by - 66 - 4]; })();
const PUMP_HUB = [0, -68];

/** Vertical seams down the visible cliff band (between the land's edge and dy below it). */
function cliffSeams(edge, dy, step, color, R) {
  let d = "";
  for (let i = 0; i < edge.length; i += 3) {
    const [x, y] = edge[i];
    if (R() < 0.45) continue;
    const h = 8 + R() * (dy - 14);
    d += `M${r1(x)} ${r1(y + 6)}l${r1((R() - 0.5) * 4)} ${r1(h)}`;
  }
  return `<path d="${d}" stroke="${color}" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".9"/>`;
}
/** The map's frame (the site's card: a lime hairline with bright corners) and a compass rose whose north is the Send rocket. */
function seaFrame(W, H) {
  const m = 16, c = 70;
  let s = `<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" rx="28" fill="none" stroke="${C.lime2}" stroke-width="2" opacity=".28"/>`;
  const corner = (x, y, sx, sy) => `M${x + sx * c} ${y}L${x + sx * 18} ${y}Q${x} ${y} ${x} ${y + sy * 18}L${x} ${y + sy * c}`;
  const cd = corner(m, m, 1, 1) + corner(W - m, m, -1, 1) + corner(m, H - m, 1, -1) + corner(W - m, H - m, -1, -1);
  s += `<path d="${cd}" fill="none" stroke="${C.lime2}" stroke-width="12" opacity=".14" stroke-linecap="round"/><path d="${cd}" fill="none" stroke="${C.lime2}" stroke-width="4" stroke-linecap="round" opacity=".9"/>`;
  // compass rose, top-left in the open sea
  const k = kit({ seed: 99 }), cx = 112, cy = 108, R0 = 58;
  k.circ(cx, cy, R0 + 6, C.ink2, { op: 0.9 });
  k.flat(() => {
    k.circ(cx, cy, R0, "none", { sc: C.lime2, sw: 2.4, nol: true, op: 0.9 });
    k.circ(cx, cy, R0 - 9, "none", { sc: C.lime2, sw: 1, nol: true, op: 0.45 });
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2, r0 = R0 - (i % 4 ? 4 : 9);
      k.stroke([[cx + Math.cos(a) * r0, cy + Math.sin(a) * r0], [cx + Math.cos(a) * R0, cy + Math.sin(a) * R0]], C.lime2, i % 4 ? 1 : 2, { op: 0.8 });
    }
  });
  const star = (a, len, w, col, shade) => {
    const ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca;
    const tip = [cx + ca * len, cy + sa * len], l = [cx + px * w, cy + py * w], r = [cx - px * w, cy - py * w];
    k.poly([[cx, cy], l, tip], col);
    k.flat(() => k.poly([[cx, cy], r, tip], shade, { ns: true }));
  };
  for (let i = 0; i < 4; i++) star(Math.PI / 4 + (i * Math.PI) / 2, R0 * 0.62, 7, C.gold, C.goldD);
  for (let i = 1; i < 4; i++) star(-Math.PI / 2 + (i * Math.PI) / 2, R0 * 0.86, 9, "#e8eef5", "#9aa8b8");
  k.rocket(cx, cy - 4, 13, { flame: false });
  k.circ(cx, cy + 8, 4, C.lime2);
  return `<g class="map-frame">${k.defs()}${s}${k.body()}</g>`;
}

// ---------------------------------------------------------------- the static layer (cached)
let STATIC = null;
function buildStatic() {
  const R = rng(20261026);
  const rnd = (a, b) => a + R() * (b - a);
  const L = [];
  const defs = [];
  const isle = spline(ISLAND, true, 10);
  const isleD = dPts(isle, true);
  const shift = (dy) => dPts(isle.map(([x, y]) => [x, y + dy]), true);
  const Z = zones();
  const river = spline(MAP.river, false, 12);
  const roadPts = MAP.paths.map(([a, b], i) => ({ a, b, pts: roadCurve(a, b, i) }));
  const BK = 60, buckets = new Map();
  for (const r of roadPts) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, ay] = r.pts[i], [bx, by] = r.pts[i + 1];
      const key = `${Math.floor((ax + bx) / 2 / BK)},${Math.floor((ay + by) / 2 / BK)}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push([r.pts[i], r.pts[i + 1]]);
    }
  }
  const nearRoad = (x, y, m) => {
    const cx = Math.floor(x / BK), cy = Math.floor(y / BK), rr = Math.ceil(m / BK) + 1;
    for (let i = -rr; i <= rr; i++) for (let j = -rr; j <= rr; j++) {
      const b = buckets.get(`${cx + i},${cy + j}`);
      if (b) for (const seg of b) if (distToPolyline(x, y, seg) < m) return true;
    }
    return false;
  };
  const nearRiver = (x, y, m) => distToPolyline(x, y, river) < m;
  const onTerrace = (x, y) => TERRACES.some((t) => ((x - t.cx) / t.hw) ** 2 + ((y - t.cy) / t.d) ** 2 < 1.1);
  const isleC = spline(ISLAND, true, 4);
  const inside = (x, y, m) => inPoly(x, y, isleC) && inPoly(x - m, y, isleC) && inPoly(x + m, y, isleC) && inPoly(x, y - m, isleC) && inPoly(x, y + m * 0.6, isleC);
  // the Frontier's isle has its own outline and its own random stream (so the main island stays as it was)
  const fisle = spline(FISLE, true, 10), fisleD = dPts(fisle, true);
  const fisleC = spline(FISLE, true, 4);
  const insideF = (x, y, m) => inPoly(x, y, fisleC) && inPoly(x - m, y, fisleC) && inPoly(x + m, y, fisleC) && inPoly(x, y - m, fisleC) && inPoly(x, y + m * 0.6, fisleC);
  const RF = rng(20261027);
  const frnd = (a, b) => a + RF() * (b - a);
  // Send Town's isle too: its own outline and random stream (the older isles stay exactly as they were)
  const tisle = spline(TISLE, true, 10), tisleD = dPts(tisle, true);
  const insideT = (x, y, m) => inPoly(x, y, TISLE_C) && inPoly(x - m, y, TISLE_C) && inPoly(x + m, y, TISLE_C) && inPoly(x, y - m, TISLE_C) && inPoly(x, y + m * 0.6, TISLE_C);
  const insideP = (x, y, m) => inPoly(x, y, PISLE_C) && inPoly(x - m, y, PISLE_C) && inPoly(x + m, y, PISLE_C) && inPoly(x, y - m, PISLE_C) && inPoly(x, y + m * 0.6, PISLE_C);
  const RT = rng(20261028);
  const trnd = (a, b) => a + RT() * (b - a);
  const W = MAP.width, H = MAP.height;

  // sea: iso lattice + wave marks
  let g = "";
  for (let c = -1800 - 64 * Math.ceil((2 * H) / 64); c < W + 2 * H; c += 64) g += `M${c} 0L${c + 2 * H} ${H}M${c + 3600} 0L${c + 3600 - 2 * H} ${H}`;
  L.push(`<path d="${g}" stroke="${C.lime2}" stroke-width="1.2" opacity=".09" fill="none"/>`);
  L.push(seaFrame(W, H));
  let waves = "";
  for (let i = 0; i < 140; i++) {
    const x = rnd(0, 3000), y = rnd(0, 1800);
    if (inPoly(x, y - 60, isle)) continue;
    waves += `M${r1(x)} ${r1(y)}q8 -5 16 0q8 5 16 0`;
  }
  for (let i = 0; i < 120; i++) {
    const x = frnd(0, OLD_W), y = frnd(1800, H);
    if (inPoly(x, y - 60, isle) || inPoly(x, y - 70, fisle) || inPoly(x, y + 16, fisle)) continue;
    waves += `M${r1(x)} ${r1(y)}q8 -5 16 0q8 5 16 0`;
  }
  for (let i = 0; i < 150; i++) {
    const x = trnd(OLD_W - 60, W), y = trnd(0, H);
    if (inPoly(x, y - 60, isle) || inPoly(x, y + 16, isle) || inPoly(x, y - 70, fisle) || inPoly(x, y + 16, fisle) || inPoly(x, y - 70, tisle) || inPoly(x, y + 16, tisle) || inPoly(x, y - 40, PISLE_C)) continue;
    waves += `M${r1(x)} ${r1(y)}q8 -5 16 0q8 5 16 0`;
  }
  L.push(`<path d="${waves}" stroke="#ffffff" stroke-width="2" opacity=".14" fill="none" stroke-linecap="round"/>`);
  // island: shadow, cliff strata, foam
  L.push(`<path d="${shift(84)}" fill="${INK}" opacity=".45"/>`);
  L.push(`<path d="${shift(66)}" fill="none" stroke="#ffffff" stroke-width="16" opacity=".07"/>`);
  L.push(`<path d="${shift(58)}" fill="#0c0e09" stroke="${INK}" stroke-width="6"/>`);
  L.push(`<path d="${shift(58)}" fill="none" stroke="${C.lime2}" stroke-width="12" opacity=".16"/><path d="${shift(58)}" fill="none" stroke="${C.lime2}" stroke-width="2.6" opacity=".85"/>`);
  L.push(`<path d="${shift(42)}" fill="#14170f"/>`);
  L.push(cliffSeams(isle, 42, 14, "#22261b", rng(31)));
  L.push(`<path d="${shift(26)}" fill="#1f2419"/>`);
  L.push(`<path d="${shift(12)}" fill="#2c3224"/>`);
  L.push(`<path d="${shift(64)}" fill="none" stroke="#dff6ff" stroke-width="2" opacity=".4" stroke-dasharray="22 16"/>`);
  // ground
  defs.push(`<clipPath id="§isle"><path d="${isleD}"/></clipPath>`);
  defs.push(`<radialGradient id="§gV" cx="2420" cy="1000" r="1100" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#94c845"/><stop offset="1" stop-color="#7fb53f"/></radialGradient>`);
  defs.push(`<radialGradient id="§gF" cx="1500" cy="560" r="560" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#46505c"/><stop offset=".72" stop-color="#4c5662"/><stop offset="1" stop-color="#5d7050" stop-opacity="0"/></radialGradient>`);
  defs.push(`<radialGradient id="§gK" cx="560" cy="980" r="800" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#78b04a"/><stop offset="1" stop-color="#6aa543"/></radialGradient>`);
  L.push(`<path d="${isleD}" fill="url(#§gK)" stroke="${INK}" stroke-width="5"/>`);
  let gr = `<g clip-path="url(#§isle)">`;
  const valleyPoly = [...spline(MAP.river, false, 6), [3000, 1800], [3000, 0], [MAP.river[0][0], 0]];
  gr += `<path d="${dPts(valleyPoly, true)}" fill="url(#§gV)"/>`;
  for (let i = 0; i < 320; i++) {
    const x = rnd(40, 2960), y = rnd(80, 1780), rx = rnd(30, 110);
    const reg = regionOf(x, y);
    const c = reg === "forge" && onTerrace(x, y) ? (R() < 0.5 ? "#5a6676" : "#3e4853") : R() < 0.5 ? "#a3d356" : "#4e8f3a";
    gr += `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx)}" ry="${r1(rx * 0.45)}" fill="${c}" opacity="${(rnd(0.12, 0.28)).toFixed(2)}"/>`;
  }
  let tufts = "", tuftsL = "";
  for (let i = 0; i < 1100; i++) {
    const x = rnd(40, 2960), y = rnd(90, 1780);
    if (onTerrace(x, y)) continue;
    const s = `M${r1(x - 4)} ${r1(y - 5)}L${r1(x)} ${r1(y)}L${r1(x + 4)} ${r1(y - 6)}`;
    if (R() < 0.65) tufts += s; else tuftsL += s;
  }
  gr += `<path d="${tufts}" stroke="#3f7a2e" stroke-width="1.8" fill="none" opacity=".55"/><path d="${tuftsL}" stroke="#c8ec7a" stroke-width="1.6" fill="none" opacity=".5"/>`;
  gr += `<path d="${isleD}" fill="none" stroke="#2f5a26" stroke-width="26" opacity=".35"/><path d="${isleD}" fill="none" stroke="#d6f59a" stroke-width="4" opacity=".55"/>`;
  gr += `</g>`;
  L.push(gr);

  // the Frontier: red-rock cliffs, rose sand, the crier's square
  const fshift = (dy) => dPts(fisle.map(([x, y]) => [x, y + dy]), true);
  L.push(`<path d="${fshift(84)}" fill="${INK}" opacity=".45"/>`);
  L.push(`<path d="${fshift(66)}" fill="none" stroke="#ffffff" stroke-width="16" opacity=".07"/>`);
  L.push(`<path d="${fshift(58)}" fill="#120b0e" stroke="${INK}" stroke-width="6"/>`);
  L.push(`<path d="${fshift(58)}" fill="none" stroke="${PINK}" stroke-width="12" opacity=".18"/><path d="${fshift(58)}" fill="none" stroke="${PINK}" stroke-width="2.6" opacity=".85"/>`);
  L.push(`<path d="${fshift(42)}" fill="#1f1216"/>`);
  L.push(cliffSeams(fisle, 42, 14, "#33202a", rng(32)));
  L.push(`<path d="${fshift(26)}" fill="#3a2128"/>`);
  L.push(`<path d="${fshift(12)}" fill="#5a3034"/>`);
  L.push(`<path d="${fshift(64)}" fill="none" stroke="#ffe0f2" stroke-width="2" opacity=".4" stroke-dasharray="22 16"/>`);
  defs.push(`<clipPath id="§fisle"><path d="${fisleD}"/></clipPath>`);
  defs.push(`<radialGradient id="§gR" cx="1500" cy="2350" r="1500" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ecc096"/><stop offset="1" stop-color="#dea07e"/></radialGradient>`);
  L.push(`<path d="${fisleD}" fill="url(#§gR)" stroke="${INK}" stroke-width="5"/>`);
  let fg = `<g clip-path="url(#§fisle)">`;
  for (let i = 0; i < 170; i++) {
    const x = frnd(60, 2960), y = frnd(1930, 2790), rx = frnd(30, 110);
    fg += `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx)}" ry="${r1(rx * 0.42)}" fill="${RF() < 0.5 ? "#f7d6ad" : "#c98466"}" opacity="${frnd(0.14, 0.3).toFixed(2)}"/>`;
  }
  let ripples = "", ftufts = "";
  for (let i = 0; i < 260; i++) {
    const x = frnd(60, 2960), y = frnd(1940, 2780);
    if (RF() < 0.45) ripples += `M${r1(x - 14)} ${r1(y)}q7 -4 14 0q7 4 14 0`;
    else ftufts += `M${r1(x - 4)} ${r1(y - 5)}L${r1(x)} ${r1(y)}L${r1(x + 4)} ${r1(y - 6)}`;
  }
  fg += `<path d="${ripples}" stroke="#c98466" stroke-width="2" fill="none" opacity=".45" stroke-linecap="round"/><path d="${ftufts}" stroke="#9c7a4a" stroke-width="1.7" fill="none" opacity=".6"/>`;
  fg += `<path d="${fisleD}" fill="none" stroke="#9c504a" stroke-width="26" opacity=".3"/><path d="${fisleD}" fill="none" stroke="#ffe8cc" stroke-width="4" opacity=".6"/>`;
  fg += `</g>`;
  L.push(fg);
  const fres = []; // [x, y, r]: Frontier ground kept clear of props
  const sq = MAP.locations.crier;
  if (sq) {
    const [px, py, prx, pry] = [sq.x, sq.y + 10, 150, 72];
    let pz = `<ellipse cx="${px}" cy="${py + 6}" rx="${prx + 4}" ry="${pry + 4}" fill="${INK}" opacity=".35"/><ellipse cx="${px}" cy="${py}" rx="${prx}" ry="${pry}" fill="#efd5ab" stroke="${INK}" stroke-width="4"/>`;
    pz += `<ellipse cx="${px}" cy="${py}" rx="${prx - 16}" ry="${pry - 8}" fill="none" stroke="#d6ad84" stroke-width="3" stroke-dasharray="12 8"/><ellipse cx="${px}" cy="${py}" rx="${prx - 46}" ry="${pry - 22}" fill="none" stroke="#d6ad84" stroke-width="2.4" stroke-dasharray="9 7"/>`;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      pz += `<path d="M${r1(px + c * (prx - 46))} ${r1(py + sn * (pry - 22))}L${r1(px + c * (prx - 16))} ${r1(py + sn * (pry - 8))}" stroke="#d6ad84" stroke-width="2"/>`;
    }
    L.push(`<g class="map-square">${pz}</g>`);
    fres.push([px, py, prx + 10]);
  }

  // Send Town: ink cliffs under a gold neon rim, dark paving with the site's lime grid, a park, the plaza
  const tshift = (dy) => dPts(tisle.map(([x, y]) => [x, y + dy]), true);
  L.push(`<path d="${tshift(84)}" fill="${INK}" opacity=".45"/>`);
  L.push(`<path d="${tshift(66)}" fill="none" stroke="#ffffff" stroke-width="16" opacity=".07"/>`);
  L.push(`<path d="${tshift(58)}" fill="#0c0e09" stroke="${INK}" stroke-width="6"/>`);
  L.push(`<path d="${tshift(58)}" fill="none" stroke="${C.gold}" stroke-width="12" opacity=".18"/><path d="${tshift(58)}" fill="none" stroke="${C.gold}" stroke-width="2.6" opacity=".9"/>`);
  L.push(`<path d="${tshift(42)}" fill="#15180f"/>`);
  L.push(cliffSeams(tisle, 42, 14, "#262a1d", rng(33)));
  {
    // the town's lit lower floors, in the cliff
    let wins = "";
    for (let i = 0; i < tisle.length; i += 2) {
      const [x, y] = tisle[i], [x2, y2] = tisle[(i + 1) % tisle.length];
      if (x2 >= x || RT() < 0.35) continue; // only the south-facing run of the coast (drawn right to left) shows its face
      wins += `M${r1(x)} ${r1(y + 22 + RT() * 10)}h4`;
    }
    L.push(`<path d="${wins}" stroke="${C.goldL}" stroke-width="3.4" opacity=".75"/>`);
  }
  L.push(`<path d="${tshift(26)}" fill="#20241a"/>`);
  L.push(`<path d="${tshift(12)}" fill="#2b3024"/>`);
  L.push(`<path d="${tshift(64)}" fill="none" stroke="#fff2cc" stroke-width="2" opacity=".4" stroke-dasharray="22 16"/>`);
  defs.push(`<clipPath id="§tisle"><path d="${tisleD}"/></clipPath>`);
  defs.push(`<radialGradient id="§gT" cx="3600" cy="1360" r="900" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#4c5342"/><stop offset="1" stop-color="#3b4134"/></radialGradient>`);
  L.push(`<path d="${tisleD}" fill="url(#§gT)" stroke="${INK}" stroke-width="5"/>`);
  const tres = []; // [x, y, r]: town ground kept clear of props (the plaza square)
  const park = []; // [x, y, rx, ry]: lawns, where the trees go
  {
    let tg = `<g clip-path="url(#§tisle)">`;
    // paving slabs, then the site's lime grid over them
    let slabs = "";
    for (let i = 0; i < 260; i++) {
      const x = trnd(3080, 4120), y = trnd(560, 2200), w = trnd(18, 42);
      slabs += `M${r1(x - w)} ${r1(y)}l${r1(w)} ${r1(-w / 2)}l${r1(w)} ${r1(w / 2)}l${r1(-w)} ${r1(w / 2)}Z`;
    }
    tg += `<path d="${slabs}" fill="#5a614e" opacity=".35"/>`;
    let grid = "";
    for (let c = -1400; c <= 3100; c += 96) grid += `M${c + 1120} 560L${c + 4400} 2200`;
    for (let c = 4100; c <= 8600; c += 96) grid += `M${c - 1120} 560L${c - 4400} 2200`;
    tg += `<path d="${grid}" stroke="${C.lime2}" stroke-width="1.6" opacity=".28" fill="none"/>`;
    // the park between the Power Tower and the plaza, and a lawn by the coast
    for (const [x, y, rx, ry] of [[3580, 1030, 128, 62], [3740, 1545, 70, 32], [3420, 1545, 70, 32]]) {
      park.push([x, y, rx, ry]);
      tg += `<path d="M${x - rx} ${y}L${x} ${y - ry}L${x + rx} ${y}L${x} ${y + ry}Z" fill="#2b3024" transform="translate(0 5)"/><path d="M${x - rx} ${y}L${x} ${y - ry}L${x + rx} ${y}L${x} ${y + ry}Z" fill="#79b33e" stroke="${INK}" stroke-width="3"/>`;
      let st = "";
      for (let j = 1; j < 6; j++) { const t = j / 6; st += `M${r1(x - rx + rx * t)} ${r1(y - ry * t)}L${r1(x + rx * t)} ${r1(y + ry - ry * t)}`; }
      tg += `<path d="${st}" stroke="#6aa33a" stroke-width="5" opacity=".7"/><path d="M${x - rx + 8} ${y}L${x} ${y - ry + 4}L${x + rx - 8} ${y}" fill="none" stroke="#c8ec7a" stroke-width="2" opacity=".6"/>`;
    }
    tg += `<path d="${tisleD}" fill="none" stroke="#14170f" stroke-width="26" opacity=".35"/><path d="${tisleD}" fill="none" stroke="#fff2cc" stroke-width="3" opacity=".4"/>`;
    tg += `</g>`;
    L.push(tg);
    // the plaza: a round stone square with gold rings and a lime neon edge, where people meet
    const pq = MAP.locations.plaza;
    if (pq) {
      const [px, py, prx, pry] = [pq.x, pq.y + 4, 214, 106];
      let pz = `<ellipse cx="${px}" cy="${py + 7}" rx="${prx + 5}" ry="${pry + 5}" fill="${INK}" opacity=".4"/><ellipse cx="${px}" cy="${py}" rx="${prx}" ry="${pry}" fill="#8b8d76" stroke="${INK}" stroke-width="4"/>`;
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
        pz += `<path d="M${r1(px + c * 60)} ${r1(py + sn * 30)}L${r1(px + c * (prx - 12))} ${r1(py + sn * (pry - 6))}" stroke="#74765f" stroke-width="2"/>`;
      }
      pz += `<ellipse cx="${px}" cy="${py}" rx="${prx - 30}" ry="${pry - 15}" fill="none" stroke="${C.gold}" stroke-width="3" stroke-dasharray="14 9" opacity=".85"/>`;
      pz += `<ellipse cx="${px}" cy="${py}" rx="${prx - 4}" ry="${pry - 2}" fill="none" stroke="${C.lime2}" stroke-width="9" opacity=".18"/><ellipse cx="${px}" cy="${py}" rx="${prx - 4}" ry="${pry - 2}" fill="none" stroke="${C.lime2}" stroke-width="2.2" opacity=".9"/>`;
      L.push(`<g class="map-plaza">${pz}</g>`);
      tres.push([px, py, prx + 8]);
    }
  }

  // kits for the land features (outline silhouettes)
  const land = kit({ seed: 11 });

  // Kingdom: castle hills + walls + the castle
  let hills = "";
  const hill = (cx, cy, rx, ry, col) => {
    const m = mat(col, 0.3, 0.35);
    const top = `M${cx - rx} ${cy + ry * 0.3}Q${cx - rx * 0.62} ${cy - ry} ${cx} ${cy - ry}Q${cx + rx * 0.62} ${cy - ry} ${cx + rx} ${cy + ry * 0.3}`;
    const cid = `§hill${Math.round(cx)}`;
    defs.push(`<clipPath id="${cid}"><path d="${top}Z"/></clipPath><linearGradient id="${cid}f" x1="0" y1="0" x2="0" y2="1"><stop offset=".7" stop-color="${m.l}"/><stop offset="1" stop-color="${m.l}" stop-opacity="0"/></linearGradient>`);
    hills += `<path d="${top}Z" fill="url(#${cid}f)"/><g clip-path="url(#${cid})"><ellipse cx="${cx + rx * 0.55}" cy="${cy + ry * 0.1}" rx="${rx * 0.62}" ry="${ry * 1.1}" fill="${m.r}" opacity=".55"/><ellipse cx="${cx - rx * 0.35}" cy="${cy - ry * 0.62}" rx="${rx * 0.38}" ry="${ry * 0.22}" fill="${m.hi}" opacity=".5"/></g>`;
    const q = (a, c, b, t) => [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
    const A = [cx - rx, cy + ry * 0.3], M = [cx, cy - ry], B = [cx + rx, cy + ry * 0.3];
    const crest = [...Array.from({ length: 9 }, (_, i) => q(A, [cx - rx * 0.62, cy - ry], M, 0.28 + (i / 8) * 0.72)), ...Array.from({ length: 9 }, (_, i) => q(M, [cx + rx * 0.62, cy - ry], B, ((i + 1) / 9) * 0.72))];
    hills += `<path d="${dPts(crest)}" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" opacity=".85"/><path d="${dPts(crest)}" fill="none" stroke="${m.hi}" stroke-width="2" transform="translate(2 4)" opacity=".6"/>`;
  };
  hill(310, 370, 210, 105, "#5f9d42");
  hill(940, 380, 230, 100, "#5f9d42");
  hill(590, 330, 300, 150, "#68a648");
  // curtain wall along the crest
  const wall = (pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = [pts[i], pts[i + 1]], h = 22;
      land.poly([a, b, [b[0], b[1] - h], [a[0], a[1] - h]], "#cdb894");
      land.flat(() => {
        land.poly([[a[0], a[1] - h], [b[0], b[1] - h], [b[0] + 4, b[1] - h - 4], [a[0] + 4, a[1] - h - 4]], "#e6d6b2", { ns: true });
        const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 14);
        for (let j = 0; j < n; j++) {
          const t = (j + 0.25) / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - h;
          land.poly([[x, y], [x + 7, y], [x + 7, y - 6], [x, y - 6]], "#d8c7a0", { sw: 1.2 });
        }
        land.stroke([[a[0], a[1] - 8], [b[0], b[1] - 8]], "#b29f7a", 1.2, { op: 0.8 });
      });
    }
  };
  const tower2d = (x, y, h, roof) => {
    land.poly([[x - 11, y], [x + 11, y], [x + 11, y - h], [x - 11, y - h]], "#d4c19c");
    land.flat(() => land.poly([[x + 3, y], [x + 11, y], [x + 11, y - h], [x + 3, y - h]], "#b09c78", { ns: true }));
    land.path(`M${x - 15} ${y - h}L${x} ${y - h - 30}L${x + 15} ${y - h}Q${x} ${y - h + 6} ${x - 15} ${y - h}Z`, roof);
    land.flat(() => land.path(`M${x} ${y - h - 30}L${x + 15} ${y - h}Q${x + 7} ${y - h + 4} ${x + 3} ${y - h + 4}Z`, shd(roof, 0.35), { ns: true }));
    land.glow(x - 3, y - h * 0.55, 8, 9, C.gold, 0.6);
    land.poly([[x - 5, y - h * 0.45], [x - 1, y - h * 0.45], [x - 1, y - h * 0.65], [x - 5, y - h * 0.65]], C.glass, { sw: 1.2 });
    land.line([[x, y - h - 30], [x, y - h - 46]], C.woodD, 1.8);
    land.g("anim-flag", () => land.poly([[x, y - h - 46], [x + 14, y - h - 42], [x, y - h - 37]], roof === C.roofP ? C.red : C.gold), { st: "transform-origin:0% 50%" });
  };
  wall([[90, 420], [200, 352], [330, 330]]);
  wall([[820, 330], [960, 352], [1080, 398]]);
  tower2d(200, 352, 40, C.roofP);
  tower2d(960, 352, 40, C.roofP);
  tower2d(90, 420, 30, C.roofT);
  tower2d(1080, 398, 30, C.roofT);
  const castle = kit({ seed: 5 });
  {
    const k = castle, st = mat("#d8c6a0", 0.24, 0.34), roofP = mat(C.roofP, 0.26, 0.36), roofT = mat(C.roofT, 0.26, 0.36);
    const tw = (x, y, h, rm, flagC) => {
      k.cyl(x, y, 0, 12, h, st, { bands: [0.85], bandColor: "#b09c78" });
      const a = k.cone(x, y, h, 15, 34, rm, { curve: 0.5, brim: 2 });
      k.line([a, [a[0], a[1] - 16]], C.woodD, 1.8);
      k.g("anim-flag", () => k.poly([[a[0], a[1] - 16], [a[0] + 16, a[1] - 12], [a[0], a[1] - 7]], flagC), { st: "transform-origin:0% 50%" });
      const w = k.P(x - 4, y + 12, h * 0.6);
      k.glow(w[0], w[1], 8, 9, C.gold, 0.6);
      k.poly([[w[0] - 2.5, w[1] + 4], [w[0] + 2.5, w[1] + 4], [w[0] + 2.5, w[1] - 4], [w[0] - 2.5, w[1] - 4]], C.glass, { sw: 1.2 });
    };
    tw(-64, -44, 50, roofT, C.gold);
    k.box(-64, -48, 0, 128, 8, 30, st);
    tw(64, -44, 54, roofP, C.red);
    k.box(-68, -44, 0, 8, 88, 30, st);
    const keep = k.box(-26, -24, 0, 52, 40, 62, st);
    for (const u of [8, 22, 36]) k.win(keep.L, u, 34, 7, 11, { arch: true });
    for (const u of [10, 24]) k.win(keep.R, u, 34, 7, 11, { arch: true });
    k.banner(keep.L, 22, 26, 8, 18, C.red, { emblem: C.gold });
    const hp = k.hip(-26, -24, 62, 52, 40, 30, roofP, { ov: 6 });
    k.line([hp.apex, [hp.apex[0], hp.apex[1] - 24]], C.woodD, 2.2);
    k.g("anim-flag", () => k.poly([[hp.apex[0], hp.apex[1] - 24], [hp.apex[0] + 24, hp.apex[1] - 20], [hp.apex[0] + 18, hp.apex[1] - 14], [hp.apex[0] + 24, hp.apex[1] - 8], [hp.apex[0], hp.apex[1] - 10]], C.red), { st: "transform-origin:0% 50%" });
    k.box(60, -44, 0, 8, 88, 30, st);
    const fw = k.box(-64, 40, 0, 128, 8, 30, st);
    k.farch(fw.L, 52, 0, 24, 24, "#2a2238");
    k.flat(() => { for (let u = 2; u < 128; u += 10) k.fq(fw.L, u, 30, u + 5, 35, "#e6d6b2", { sw: 1 }); });
    tw(-64, 44, 46, roofP, C.red);
    tw(64, 44, 50, roofT, C.gold);
  }
  L.push(land.defs(), castle.defs());
  const landHills = land.body();

  // Forge Peak: back peaks with ice caps, lime veins, stepped terraces
  const peaks = kit({ seed: 7 });
  {
    const k = peaks;
    const face = (pts, c) => k.poly(pts, c);
    const veins = (paths) => k.flat(() => {
      for (const p of paths) {
        k.stroke(p, C.lime2, 7, { op: 0.25, cls: "anim-glow" });
        k.stroke(p, C.lime2, 2.2);
      }
    });
    // middle back peak
    face([[1360, 480], [1440, 250], [1500, 120], [1518, 250], [1540, 480]], "#4d5a6a");
    face([[1500, 120], [1566, 230], [1640, 480], [1540, 480], [1518, 250]], "#2a333e");
    // left peak
    face([[1040, 480], [1120, 350], [1176, 318], [1246, 160], [1310, 48], [1336, 150], [1362, 270], [1410, 480]], "#66788a");
    face([[1310, 48], [1382, 126], [1430, 205], [1470, 300], [1580, 480], [1410, 480], [1362, 270], [1336, 150]], "#36424e");
    face([[1310, 48], [1268, 122], [1292, 132], [1306, 112], [1322, 140], [1340, 126], [1336, 108]], "#e2f6ff");
    face([[1310, 48], [1336, 108], [1352, 128], [1374, 118], [1382, 126]], "#a9cbe8");
    // right peak
    face([[1430, 480], [1530, 340], [1612, 180], [1700, 36], [1722, 150], [1748, 280], [1772, 480]], "#66788a");
    face([[1700, 36], [1764, 112], [1822, 204], [1872, 300], [1970, 480], [1772, 480], [1748, 280], [1722, 150]], "#36424e");
    face([[1700, 36], [1660, 104], [1684, 118], [1698, 96], [1712, 122], [1724, 104]], "#e2f6ff");
    face([[1700, 36], [1724, 104], [1742, 120], [1758, 106], [1764, 112]], "#a9cbe8");
    k.flat(() => {
      k.poly([[1246, 160], [1176, 318], [1196, 320], [1258, 186]], "#8fa2b4", { ns: true, op: 0.8 });
      k.poly([[1612, 180], [1530, 340], [1552, 340], [1624, 204]], "#8fa2b4", { ns: true, op: 0.8 });
    });
    veins([[[1300, 160], [1286, 230], [1300, 290], [1278, 360]], [[1690, 150], [1702, 220], [1684, 300], [1700, 380]], [[1420, 240], [1440, 330], [1426, 400]]]);
    // the massif: lit west half, shaded east half, rock seams
    k.poly(MASSIF, "#323b45");
    k.flat(() => {
      k.poly([[1030, 470], [1070, 620], [1130, 780], [1205, 905], [1262, 1010], [1380, 1066], [1470, 1080], [1490, 470]], "#3f4955", { ns: true });
      for (const [x0, y0, x1, y1] of [[1090, 560, 1150, 700], [1170, 820, 1230, 930], [1860, 560, 1820, 700], [1800, 820, 1760, 940], [1330, 1000, 1360, 1060], [1650, 1000, 1630, 1060]]) k.stroke([[x0, y0], [(x0 + x1) / 2 + 8, (y0 + y1) / 2], [x1, y1]], "#2a2c40", 2.4, { op: 0.8 });
    });
    // terraces (back to front)
    for (const t of TERRACES) {
      const pts = terracePts(t);
      k.poly(pts.map(([x, y]) => [x, y + 26]), "#1d2228");
      k.flat(() => {
        const front = pts.filter(([, y]) => y > t.cy - 4);
        k.stroke(front.map(([x, y]) => [x, y + 13]), "#2c343d", 9, { op: 0.9 });
        for (let i = 0; i < 6; i++) {
          const x = t.cx - t.hw * 0.7 + (i / 5) * t.hw * 1.4, y0 = t.cy + t.d * Math.sqrt(Math.max(0, 1 - ((x - t.cx) / t.hw) ** 2)) * 0.98;
          k.stroke([[x, y0 + 4], [x + 4, y0 + 12], [x - 2, y0 + 20]], C.lime2, 1.6, { op: 0.8, cls: "anim-glow" });
        }
      });
      k.poly(pts, "#4c5764");
      k.flat(() => {
        k.poly(terracePts({ ...t, hw: t.hw - 14, d: t.d - 10 }), "#566271", { ns: true });
        const front = pts.filter(([, y]) => y > t.cy - 2);
        k.stroke(front, "#8d9cab", 2.4, { op: 0.9 });
      });
    }
  }
  L.push(peaks.defs());
  L.push(`<g class="map-hills">${hills}${landHills}</g>`);
  L.push(`<g class="map-castle" transform="translate(590 268)">${castle.body()}</g>`);
  L.push(`<g class="map-peak">${peaks.body()}</g>`);

  // the Frontier's red mesas, where the ground is clear of buildings, names and roads
  const clearF = (x, y, rx, ry) => [[0, 0], [rx, 0], [-rx, 0], [0, ry], [0, -ry], [rx * 0.7, ry * 0.7], [-rx * 0.7, ry * 0.7], [rx * 0.7, -ry * 0.7], [-rx * 0.7, -ry * 0.7]]
    .every(([dx, dy]) => !inZones(x + dx, y + dy, Z, 10) && !nearRoad(x + dx, y + dy, 24) && insideF(x + dx, y + dy, 16) && !fres.some(([a, b, r]) => Math.hypot(a - x - dx, (b - y - dy) * 1.6) < r));
  const mesas = kit({ seed: 31 });
  for (const [x, y, rx, h] of [[180, 2380, 72, 54], [2815, 2165, 60, 46], [2805, 2600, 66, 52], [1010, 2520, 54, 40], [2310, 2520, 52, 38], [560, 2215, 46, 34], [1880, 2215, 48, 36]]) {
    if (!clearF(x, y - h * 0.4, rx + 6, rx * 0.5 + h * 0.5)) continue;
    mesa(mesas, x, y, rx, h);
    fres.push([x, y, rx + 14]);
  }
  L.push(mesas.defs(), `<g class="map-mesas">${mesas.body()}</g>`);
  const pumps = [];
  for (const [wx, wy] of [[430, 2230], [1650, 2230], [2620, 2230]]) {
    let best = null, bd = 240;
    for (let y = wy - 150; y <= wy + 150; y += 15) {
      for (let x = wx - 240; x <= wx + 240; x += 15) {
        const d = Math.hypot(x - wx, y - wy);
        if (d < bd && clearF(x, y - 30, 20, 34)) (best = [x, y]), (bd = d);
      }
    }
    if (best) pumps.push(best), fres.push([best[0], best[1], 40]);
  }

  // the river: spring + waterfall at the mountain foot, out to the sea in the south
  const rv = dPts(river);
  L.push(`<path d="${rv}" fill="none" stroke="${INK}" stroke-width="70" stroke-linejoin="round" stroke-linecap="round"/>`);
  L.push(`<path d="${rv}" fill="none" stroke="#d9c58e" stroke-width="64" stroke-linejoin="round" stroke-linecap="round"/>`);
  L.push(`<path d="${rv}" fill="none" stroke="#1d6f9a" stroke-width="50" stroke-linejoin="round" stroke-linecap="round"/>`);
  L.push(`<path d="${rv}" fill="none" stroke="#3fb7d9" stroke-width="42" stroke-linejoin="round" stroke-linecap="round"/>`);
  L.push(`<path d="${rv}" fill="none" stroke="#8de3f5" stroke-width="3" stroke-dasharray="14 22" class="anim-flow" opacity=".9"/>`);
  L.push(`<path d="${dPts(river.map(([x, y]) => [x - 11, y]))}" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="6 30" class="anim-flow" opacity=".7" style="animation-duration:1.8s"/>`);
  const [sx, sy] = MAP.river[0];
  L.push(`<ellipse cx="${sx}" cy="${sy}" rx="58" ry="30" fill="${INK}"/><ellipse cx="${sx}" cy="${sy}" rx="54" ry="27" fill="#3fb7d9"/><ellipse cx="${sx - 8}" cy="${sy - 4}" rx="34" ry="14" fill="#8de3f5" opacity=".45"/>`);
  L.push(`<path d="M${sx - 26} ${sy - 12}L${sx - 30} ${sy - 120}L${sx + 2} ${sy - 128}L${sx + 6} ${sy - 12}Z" fill="#8de3f5" stroke="${INK}" stroke-width="3"/><path d="M${sx - 22} ${sy - 116}L${sx - 20} ${sy - 14}M${sx - 12} ${sy - 120}L${sx - 10} ${sy - 14}M${sx - 3} ${sy - 122}L${sx - 1} ${sy - 14}" stroke="#ffffff" stroke-width="2.4" stroke-dasharray="10 9" class="anim-flow" fill="none"/>`);
  for (const [dx, dy, r] of [[-22, -8, 9], [-8, -6, 10], [4, -9, 8]]) L.push(`<circle cx="${sx + dx}" cy="${sy + dy}" r="${r}" fill="#ffffff" stroke="${INK}" stroke-width="1.6"/>`);
  // the mouth: the river falls over the cliff into the strait
  const [ex, ey] = MAP.river.at(-1);
  L.push(`<path d="M${ex - 15} ${ey - 50}L${ex - 16} ${ey + 4}M${ex - 5} ${ey - 54}L${ex - 5} ${ey + 6}M${ex + 6} ${ey - 52}L${ex + 6} ${ey + 6}M${ex + 16} ${ey - 48}L${ex + 16} ${ey + 3}" stroke="#ffffff" stroke-width="2.4" stroke-dasharray="10 9" class="anim-flow" fill="none" opacity=".85"/>`);
  L.push(`<ellipse cx="${ex}" cy="${ey + 14}" rx="58" ry="17" fill="none" stroke="#dff6ff" stroke-width="2.4" stroke-dasharray="10 8" class="anim-flow" opacity=".7"/>`);
  for (const [dx, dy, r] of [[-28, 10, 9], [-12, 15, 12], [6, 15, 11], [24, 10, 9], [38, 6, 6]]) L.push(`<circle cx="${ex + dx}" cy="${ey + dy}" r="${r}" fill="#ffffff" stroke="${INK}" stroke-width="1.6"/>`);

  // valley fields (patchwork) in open ground
  const fieldsK = kit({ seed: 9 });
  const fieldSpots = [];
  {
    const farm = MAP.locations.farm || { x: WINDMILL[0], y: WINDMILL[1] };
    const hw = 54, hd = 24;
    for (let i = -7; i <= 7; i++) {
      for (let j = -7; j <= 7; j++) {
        const x = farm.x + (i + j) * hw + 20, y = farm.y + (j - i) * hd - 40;
        if (Math.hypot(x - farm.x, (y - farm.y) * 1.6) > 380) continue;
        const ok = [[-hw, 0], [hw, 0], [0, -hd], [0, hd], [0, 0], [-hw / 2, -hd / 2], [hw / 2, hd / 2], [hw / 2, -hd / 2], [-hw / 2, hd / 2]].every(([dx, dy]) => !inZones(x + dx, y + dy, Z, 6) && !nearRoad(x + dx, y + dy, 18) && !nearRiver(x + dx, y + dy, 46) && inside(x + dx, y + dy, 30) && Math.hypot(x + dx - WINDMILL[0], y + dy - WINDMILL[1]) > 40);
        if (ok) fieldSpots.push([x, y]);
      }
    }
    fieldSpots.sort((p, q) => p[1] - q[1]);
  }
  const crops = [["#e2b84a", "#c9952f"], ["#9ccf4a", "#6dae3a"], ["#7fbf3a", "#5a9a2e"], ["#b08a55", "#8a6a40"]];
  const fencePlan = [];
  for (const [i, [x, y]] of fieldSpots.entries()) {
    const [a, b] = crops[(i * 7 + Math.round(x / 54)) % crops.length];
    const hw = 54, hd = 24;
    const pts = [[x - hw, y], [x, y - hd], [x + hw, y], [x, y + hd]];
    fieldsK.poly(pts, a);
    fieldsK.flat(() => {
      for (let j = 1; j < 7; j++) {
        const t = j / 7;
        fieldsK.stroke([[x - hw + hw * t, y - hd * t], [x + hw * t, y + hd - hd * t]], b, 3.2, { op: 0.9 });
      }
    });
    if (!fieldSpots.some(([fx, fy]) => Math.abs(fx - x - 54) < 2 && Math.abs(fy - y - 24) < 2)) fencePlan.push([x + 42, y + 4.5]);
  }
  L.push(fieldsK.defs(), `<g class="map-fields">${fieldsK.body()}</g>`);

  // Sendling Isle: its own random stream, so the older isles are unchanged
  const pisle = spline(PISLE, true, 10), pisleD = dPts(pisle, true);
  const pshift = (dy) => dPts(pisle.map(([x, y]) => [x, y + dy]), true);
  L.push(`<path d="${pshift(70)}" fill="${INK}" opacity=".4"/>`);
  L.push(`<path d="${pshift(48)}" fill="#0c0e09" stroke="${INK}" stroke-width="5"/>`);
  L.push(`<path d="${pshift(48)}" fill="none" stroke="${C.gold}" stroke-width="8" opacity=".22"/><path d="${pshift(48)}" fill="none" stroke="${C.gold}" stroke-width="2.2"/>`);
  L.push(`<path d="${pshift(28)}" fill="#15180f"/>`);
  L.push(`<path d="${pshift(12)}" fill="#20241a"/>`);
  defs.push(`<clipPath id="§pisle"><path d="${pisleD}"/></clipPath>`);
  defs.push(`<radialGradient id="§gP" cx="3600" cy="300" r="520" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5a6244"/><stop offset="1" stop-color="#3b4134"/></radialGradient>`);
  const pr = rng(91);
  let pslabs = "";
  for (let i = 0; i < 34; i++) {
    const x = 3200 + pr() * 820, y = 90 + pr() * 400, w = 16 + pr() * 14;
    pslabs += `M${r1(x - w)} ${r1(y)}l${r1(w)} ${r1(-w / 2)}l${r1(w)} ${r1(w / 2)}l${r1(-w)} ${r1(w / 2)}Z`;
  }
  let pgrid = "";
  for (let c = 2880; c <= 4200; c += 72) pgrid += `M${c} 20L${c + 560} 580`;
  for (let c = 3480; c <= 4800; c += 72) pgrid += `M${c} 20L${c - 560} 580`;
  L.push(`<g clip-path="url(#§pisle)"><path d="${pisleD}" fill="url(#§gP)" stroke="${INK}" stroke-width="5"/><path d="${pslabs}" fill="#5a614e" opacity=".35"/><path d="${pgrid}" fill="none" stroke="${C.lime2}" stroke-width="1.4" opacity=".4"/><path d="${pisleD}" fill="none" stroke="${C.lime2}" stroke-width="2.2" opacity=".35"/></g>`);

  // roads: border pass, fill pass, centre dashes; bridges over the river
  const roadCol = { forge: ["#1d2228", "#76828f", "#a6b3bf"], kingdom: ["#5b4630", "#d9c49a", "#efe0b8"], valley: ["#5e4428", "#ddbb7c", "#f2dcae"], frontier: ["#6a3440", "#f2d3a8", "#ffb8e2"], town: ["#8fb000", "#1f2419", C.lime2], sendlings: ["#8fb000", "#1f2419", C.lime2] };
  const REGS = ["forge", "kingdom", "valley", "frontier", "town", "sendlings"];
  let rb = "", rf = { forge: "", kingdom: "", valley: "", frontier: "", town: "", sendlings: "" }, rc = { forge: "", kingdom: "", valley: "", frontier: "", town: "", sendlings: "" };
  const bridges = [], straits = [];
  const seaAt = ([x, y]) => !inPoly(x, y, isleC) && !inPoly(x, y, fisleC) && !inPoly(x, y, TISLE_C) && !inPoly(x, y, PISLE_C);
  /** Where a road is over the water: its run, trimmed at each coast by bisection and reaching 18 units onto the land (or null). */
  const seaRun = (pts) => {
    const sea = pts.map(seaAt), j0 = sea.indexOf(true), j1 = sea.lastIndexOf(true);
    if (!(j0 > 0 && j1 < pts.length - 1)) return null;
    const cross = (p, q) => {
      let a = p, b = q;
      for (let n = 0; n < 18; n++) {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (seaAt(m) === seaAt(a)) a = m; else b = m;
      }
      return a;
    };
    const c0 = cross(pts[j0 - 1], pts[j0]), c1 = cross(pts[j1 + 1], pts[j1]);
    const back = (p, q, t) => [p[0] + (p[0] - q[0]) * t, p[1] + (p[1] - q[1]) * t];
    return [back(c0, pts[j0], 18 / Math.hypot(c0[0] - pts[j0][0], c0[1] - pts[j0][1])), c0, ...pts.slice(j0, j1 + 1), c1, back(c1, pts[j1], 18 / Math.hypot(c1[0] - pts[j1][0], c1[1] - pts[j1][1]))];
  };
  for (const r of roadPts) {
    const d = dPts(r.pts);
    rb += d;
    const mid = r.pts[12], reg = regionOf(mid[0], mid[1]);
    const tA = MAP.locations[r.a]?.region === "town", tB = MAP.locations[r.b]?.region === "town";
    if (tA !== tB) {
      // a road over the water to Send Town: each half in its own isle's colours, a lit trestle bridge between
      const sea = r.pts.map(seaAt), j0 = sea.indexOf(true), j1 = sea.lastIndexOf(true);
      const m = j0 >= 0 ? Math.round((j0 + j1) / 2) : 12;
      const A = dPts(r.pts.slice(0, m + 1)), B = dPts(r.pts.slice(m));
      const ra = tA ? "town" : regionOf(...r.pts[0]), rz = tB ? "town" : regionOf(...r.pts.at(-1));
      rf[ra] += A;
      rc[ra] += A;
      rf[rz] += B;
      rc[rz] += B;
      const run = seaRun(r.pts);
      if (run) straits.push({ pts: run, town: true });
    } else if (frontierRoad(r.a, r.b) && r.pts.some(([, y]) => y <= STRAIT) && r.pts.some(([, y]) => y > STRAIT)) {
      // a road across the strait: the main island's colours up to it, the Frontier's beyond
      const f0 = r.pts[0][1] > STRAIT, i = r.pts.findIndex(([, y]) => y > STRAIT !== f0);
      const A = dPts(r.pts.slice(0, i + 1)), B = dPts(r.pts.slice(i - 1));
      const home = reg === "frontier" ? regionOf(...(f0 ? r.pts.at(-1) : r.pts[0])) : reg;
      rf[f0 ? "frontier" : home] += A;
      rc[f0 ? "frontier" : home] += A;
      rf[f0 ? home : "frontier"] += B;
      rc[f0 ? home : "frontier"] += B;
      // where it is over the water, a trestle bridge carries it
      const run = seaRun(r.pts);
      if (run) straits.push({ pts: run });
    } else {
      rf[reg] += d;
      rc[reg] += d;
    }
    const wet = r.pts.map(([x, y]) => distToPolyline(x, y, river) < 40);
    const i0 = wet.indexOf(true), i1 = wet.lastIndexOf(true);
    if (i0 >= 0) bridges.push(r.pts.slice(Math.max(0, i0 - 1), Math.min(r.pts.length, i1 + 2)));
  }
  if (MAP.paths.length) {
    L.push(`<!--roads--><g class="map-roads" fill="none" stroke-linecap="round" stroke-linejoin="round">`);
    L.push(`<path d="${rb}" stroke="${INK}" stroke-width="30" opacity=".55"/>`);
    for (const reg of REGS) if (rf[reg]) L.push(`<path d="${rf[reg]}" stroke="${roadCol[reg][0]}" stroke-width="25"/>`);
    for (const reg of REGS) if (rf[reg]) L.push(`<path d="${rf[reg]}" stroke="${roadCol[reg][1]}" stroke-width="19"/>`);
    for (const reg of REGS) if (rc[reg]) L.push(`<path d="${rc[reg]}" stroke="${roadCol[reg][2]}" stroke-width="3" stroke-dasharray="${reg === "forge" ? "2 12" : "10 14"}" opacity=".8"/>`);
    if (rf.forge) L.push(`<path d="${rf.forge}" stroke="${C.lime2}" stroke-width="1.6" stroke-dasharray="3 26" opacity=".7" class="anim-glow"/>`);
    if (rf.frontier) L.push(`<path d="${rf.frontier}" stroke="${PINK}" stroke-width="2" stroke-dasharray="3 21" opacity=".75" class="anim-glow"/>`);
    if (rf.town) L.push(`<path d="${rf.town}" stroke="${C.lime2}" stroke-width="7" opacity=".1"/>`);
    if (rf.sendlings) L.push(`<path d="${rf.sendlings}" stroke="${C.lime2}" stroke-width="7" opacity=".1"/>`);
    L.push(`</g>`);
    const br = kit({ seed: 13 });
    for (const pts of bridges) {
      const a = pts[0], b = pts[pts.length - 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      const W = 18;
      const q = [[a[0] + nx * W, a[1] + ny * W], [b[0] + nx * W, b[1] + ny * W], [b[0] - nx * W, b[1] - ny * W], [a[0] - nx * W, a[1] - ny * W]];
      br.poly(q.map(([x, y]) => [x, y + 6]), "#5a3a22");
      br.poly(q, "#b9834f");
      br.flat(() => {
        const n = Math.max(4, Math.round(len / 7));
        for (let j = 1; j < n; j++) {
          const t = j / n, cx = a[0] + dx * t, cy = a[1] + dy * t;
          br.stroke([[cx + nx * W, cy + ny * W], [cx - nx * W, cy - ny * W]], "#7a5030", 1.4);
        }
      });
      for (const s of [1, -1]) br.line([[a[0] + nx * W * s, a[1] + ny * W * s - 9], [b[0] + nx * W * s, b[1] + ny * W * s - 9]], C.woodL, 2.4);
      for (const s of [1, -1]) for (const p of [a, b]) br.line([[p[0] + nx * W * s, p[1] + ny * W * s], [p[0] + nx * W * s, p[1] + ny * W * s - 11]], C.woodD, 2.4);
    }
    L.push(br.defs(), `<g class="map-bridges">${br.body()}</g>`);
    // the strait's trestle bridges, strung with neon
    let sb = "";
    for (const { pts, town } of straits) {
      const [neonA, neonB] = town ? [C.lime2, C.gold] : [PINK, C.cyan];
      const nrm = (i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      };
      const off = (w, dz = 0) => pts.map((p, i) => [p[0] + nrm(i)[0] * w, p[1] + nrm(i)[1] * w - dz]);
      // dense samples along the deck for posts and lights
      const dense = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [a, b] = [pts[i], pts[i + 1]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12));
        for (let j = 0; j < n; j++) dense.push({ p: [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n], n: nrm(i) });
      }
      let posts = "", braces = "";
      dense.forEach(({ p, n }, i) => {
        if (i % 2 || !seaAt(p) || !seaAt([p[0], p[1] - 30])) return;
        const l = [p[0] + n[0] * 14, p[1] + n[1] * 14], r = [p[0] - n[0] * 14, p[1] - n[1] * 14];
        posts += `M${P2(l)}l0 40M${P2(r)}l0 40`;
        braces += `M${P2(l)}L${r1(r[0])} ${r1(r[1] + 28)}M${P2(r)}L${r1(l[0])} ${r1(l[1] + 28)}`;
      });
      const deck = dPts(pts);
      sb += `<path d="${posts}" stroke="${INK}" stroke-width="7"/><path d="${posts}" stroke="#7a4a30" stroke-width="3.6"/><path d="${braces}" stroke="#5a3a22" stroke-width="2"/>`;
      sb += `<path d="${deck}" stroke="${INK}" stroke-width="44" stroke-linecap="butt"/><path d="${deck}" stroke="#5a3a22" stroke-width="39" stroke-linecap="butt"/><path d="${deck}" stroke="#c48d58" stroke-width="32" stroke-linecap="butt"/><path d="${deck}" stroke="#8a5a36" stroke-width="32" stroke-dasharray="1.6 6.4" stroke-linecap="butt"/>`;
      sb += `<path d="${deck}" stroke="${town ? C.lime2 : roadCol.frontier[2]}" stroke-width="2.4" stroke-dasharray="10 14" opacity=".7"/>`;
      let rails = "", rposts = "", lightsP = "", lightsC = "";
      for (const side of [1, -1]) {
        rails += dPts(off(side * 19, 11));
        dense.forEach(({ p, n }, i) => {
          const b = [p[0] + n[0] * side * 19, p[1] + n[1] * side * 19];
          if (i % 2 === 0) rposts += `M${P2(b)}l0 -12`;
          const dot = `M${r1(b[0])} ${r1(b[1] - 12)}h.1`;
          if ((i + (side > 0 ? 0 : 1)) % 2) lightsP += dot; else lightsC += dot;
        });
      }
      sb += `<path d="${rposts}" stroke="${INK}" stroke-width="5"/><path d="${rposts}" stroke="${C.woodL}" stroke-width="2.4"/>`;
      sb += `<path d="${rails}" stroke="${INK}" stroke-width="5.4"/><path d="${rails}" stroke="${C.woodL}" stroke-width="2.6"/>`;
      sb += `<g class="anim-glow"><path d="${lightsP}" stroke="${neonA}" stroke-width="11" opacity=".35"/><path d="${lightsC}" stroke="${neonB}" stroke-width="11" opacity=".35"/></g>`;
      sb += `<path d="${lightsP}" stroke="${neonA}" stroke-width="5"/><path d="${lightsC}" stroke="${neonB}" stroke-width="5"/><path d="${lightsP}${lightsC}" stroke="#ffffff" stroke-width="2"/>`;
    }
    if (sb) L.push(`<g class="map-straits" fill="none" stroke-linejoin="round" stroke-linecap="round">${sb}</g>`);
    L.push(`<!--/roads-->`);
  }

  // props: symbols drawn once, placed with <use>
  const sym = {};
  for (const [name, fn] of Object.entries(VARIANTS)) {
    const k = propKit(fn, name.length * 17);
    defs.push(k.defs().replace(/^<defs>|<\/defs>$/g, ""));
    defs.push(`<g id="§p-${name}">${k.body()}</g>`);
    sym[name] = true;
  }
  const items = [];
  const put = (name, x, y, s = 1, extra = "") => items.push({ y, s: `<use href="#§p-${name}" transform="translate(${r1(x)} ${r1(y)})${s !== 1 ? ` scale(${s.toFixed(2)})` : ""}"${extra}/>` });
  const lampSpots = [];
  // lamps along the roads
  for (const r of roadPts) {
    const fr = frontierRoad(r.a, r.b), tr = townRoad(r.a, r.b), sr = sendlingRoad(r.a, r.b);
    for (let j = 4; j < r.pts.length - 3; j += 7) {
      const [x, y] = r.pts[j], [x2, y2] = r.pts[j + 1];
      const dx = x2 - x, dy = y2 - y, l = Math.hypot(dx, dy) || 1, side = j % 2 ? 1 : -1;
      const lx = x - (dy / l) * 20 * side, ly = y + (dx / l) * 20 * side;
      if (inZones(lx, ly, Z, 6) || nearRiver(lx, ly, 44) || lampSpots.some(([a, b]) => Math.hypot(a - lx, b - ly) < 90)) continue;
      if ((fr || tr || sr) && !(inside(lx, ly, 12) || insideF(lx, ly, 12) || insideT(lx, ly, 12) || insideP(lx, ly, 12))) continue; // not on the water
      const kind = (tr && insideT(lx, ly, 0)) || (sr && insideP(lx, ly, 0)) ? "lime" : ly > STRAIT; // gold lamps, the Frontier's pink neon, Send Town and Sendling Isle's lime
      lampSpots.push([lx, ly, kind]);
      put(kind === "lime" ? "lampT" : kind ? "lampF" : "lamp", lx, ly);
    }
  }
  // ponds in open ground, cottages along the roads
  const reserved = [];
  const free = (x, y, r) => [[0, 0], [r, 0], [-r, 0], [0, r * 0.5], [0, -r * 0.5], [r * 0.7, r * 0.35], [-r * 0.7, r * 0.35], [r * 0.7, -r * 0.35], [-r * 0.7, -r * 0.35]].every(([dx, dy]) => !inZones(x + dx, y + dy, Z, 8) && !nearRiver(x + dx, y + dy, 46) && inside(x + dx, y + dy, 30) && !nearRoad(x + dx, y + dy, 22) && !fieldSpots.some(([fx, fy]) => Math.abs(fx - x - dx) / 60 + Math.abs(fy - y - dy) / 28 < 1.1) && regionOf(x + dx, y + dy) !== "forge");
  const ponds = [];
  for (const want of [["kingdom", 2], ["valley", 2]]) {
    let got = 0;
    for (let tries = 0; tries < 900 && got < want[1]; tries++) {
      const x = rnd(120, 2900), y = rnd(500, 1700);
      if (regionOf(x, y) !== want[0] || ponds.some(([px, py]) => Math.hypot(px - x, py - y) < 500)) continue;
      if (!free(x, y, 78)) continue;
      ponds.push([x, y, rnd(46, 62)]);
      got++;
    }
  }
  let pondS = "";
  for (const [x, y, r] of ponds) {
    reserved.push([x, y, r + 16]);
    const pts = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2, j = 1 + 0.12 * Math.sin(i * 2.3 + x); return [x + Math.cos(a) * r * 1.3 * j, y + Math.sin(a) * r * 0.62 * j]; });
    const d = dPts(spline(pts, true, 6), true);
    pondS += `<path d="${d}" fill="#d9c58e" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/><path d="${d}" fill="#d9c58e" stroke="#d9c58e" stroke-width="6"/><path d="${d}" fill="#3fb7d9" stroke="#1d6f9a" stroke-width="3"/>`;
    pondS += `<ellipse cx="${r1(x - r * 0.3)}" cy="${r1(y - r * 0.18)}" rx="${r1(r * 0.6)}" ry="${r1(r * 0.18)}" fill="#8de3f5" opacity=".5"/>`;
    for (let i = 0; i < 4; i++) {
      const lx = x + rnd(-r, r), ly = y + rnd(-r * 0.35, r * 0.35);
      pondS += `<path d="M${r1(lx)} ${r1(ly)}m-7 0a7 3.6 0 1 0 14 0a7 3.6 0 1 0 -14 0Z" fill="#4f9a3a" stroke="${INK}" stroke-width="1.4"/>`;
      if (i === 1) pondS += `<circle cx="${r1(lx + 2)}" cy="${r1(ly - 1)}" r="2.4" fill="#ff8fc6" stroke="${INK}" stroke-width="1"/>`;
    }
    for (const s of [-1, 1]) {
      const bx = x + s * r * 1.1, by = y + 4;
      pondS += `<path d="M${r1(bx)} ${r1(by)}l-2 -14M${r1(bx + 4)} ${r1(by)}l1 -17M${r1(bx + 8)} ${r1(by)}l3 -12" stroke="#3f7a2e" stroke-width="2.4" stroke-linecap="round"/>`;
    }
  }
  L.push(`<g class="map-ponds">${pondS}</g>`);
  // the Frontier's free ground: off buildings, names, roads, the square, mesas and pumps
  const freeF = (x, y, r) => [[0, 0], [r, 0], [-r, 0], [0, r * 0.5], [0, -r * 0.5], [r * 0.7, r * 0.35], [-r * 0.7, r * 0.35], [r * 0.7, -r * 0.35], [-r * 0.7, -r * 0.35]].every(([dx, dy]) => !inZones(x + dx, y + dy, Z, 8) && insideF(x + dx, y + dy, 30) && !nearRoad(x + dx, y + dy, 22) && !fres.some(([a, b, rr]) => Math.hypot(a - x - dx, (b - y - dy) * 1.6) < rr));
  const cottages = [];
  for (const r of roadPts) {
    if (townRoad(r.a, r.b)) continue; // Send Town has props of its own (below)
    const fr = frontierRoad(r.a, r.b);
    for (let j = 6; j < r.pts.length - 6; j += 6) {
      const [x, y] = r.pts[j], [x2, y2] = r.pts[j + 1], l = Math.hypot(x2 - x, y2 - y) || 1;
      for (const side of [1, -1]) {
        const cx = x - ((y2 - y) / l) * 46 * side, cy = y + ((x2 - x) / l) * 46 * side;
        if (cottages.some(([a, b]) => Math.hypot(a - cx, b - cy) < 170)) continue;
        if (reserved.some(([a, b, rr]) => Math.hypot(a - cx, (b - cy) * 1.6) < rr + 30)) continue;
        if (fr) {
          // roads to the Frontier draw from its own random stream
          if (!(cy > STRAIT ? freeF(cx, cy, 30) : free(cx, cy, 30)) || RF() < 0.45) continue;
          cottages.push([cx, cy]);
          reserved.push([cx, cy, 30]);
          const reg = regionOf(cx, cy), u = RF();
          put(reg === "frontier" ? (u < 0.36 ? "shackF" : u < 0.6 ? "shackF2" : "adobeF") : reg === "kingdom" ? (u < 0.5 ? "cottageK" : "cottageK2") : u < 0.5 ? "cottageV" : "cottageV2", cx, cy, frnd(0.9, 1.05));
          continue;
        }
        if (!free(cx, cy, 30)) continue;
        if (R() < 0.45) continue;
        cottages.push([cx, cy]);
        reserved.push([cx, cy, 30]);
        const reg = regionOf(cx, cy);
        put(reg === "kingdom" ? (R() < 0.5 ? "cottageK" : "cottageK2") : R() < 0.5 ? "cottageV" : "cottageV2", cx, cy, rnd(0.9, 1.05));
      }
    }
  }
  // trees, rocks, crystals
  const coastD = (x, y) => distToPolyline(x, y, isle);
  for (let gy = 110; gy < 1770; gy += 30) {
    for (let gx = 50; gx < 2960; gx += 30) {
      const x = gx + rnd(-12, 12), y = gy + rnd(-10, 10);
      if (inZones(x, y, Z, 14)) continue;
      const reg = regionOf(x, y);
      const cd = distToPolyline(x, y, ISLAND);
      let dens = reg === "kingdom" ? 0.15 : reg === "valley" ? 0.11 : 0.1;
      if (cd < 150) dens += 0.32;
      if ((x > 1010 && x < 1120) || (x > 1830 && x < 1880)) dens += 0.2;
      if (R() > dens) continue;
      if (x > 380 && x < 830 && y < 380) continue; // castle
      if (x > 1030 && x < 1975 && y < 470) continue; // peaks
      if (Math.hypot(x - WINDMILL[0], y - WINDMILL[1] + 20) < 56) continue; // windmill
      if (reserved.some(([a, b, rr]) => Math.hypot(a - x, (b - y) * 1.6) < rr)) continue;
      if (fieldSpots.some(([fx, fy]) => Math.abs(fx - x) / 62 + Math.abs(fy - y) / 30 < 1.1)) continue;
      if (nearRiver(x, y, 48) || !inside(x, y, 24) || nearRoad(x, y, 26)) continue;
      const terr = onTerrace(x, y) || (reg === "forge" && y < 1060);
      let name;
      if (terr) name = R() < 0.55 ? (R() < 0.6 ? "crystal" : "crystalL") : "rockF";
      else if (reg === "kingdom") name = R() < 0.45 ? (R() < 0.5 ? "pine" : "pine2") : R() < 0.85 ? (R() < 0.5 ? "treeK" : "treeK2") : R() < 0.6 ? "bush" : "rock";
      else name = R() < 0.72 ? (R() < 0.45 ? "treeV" : R() < 0.7 ? "treeV2" : R() < 0.55 ? "blossom" : "autumn") : R() < 0.5 ? "bush" : R() < 0.6 ? "rock" : "flowers";
      put(name, x, y, rnd(0.85, 1.15));
    }
  }
  // the Frontier: cacti, red rocks and dry scrub
  for (let gy = 1950; gy < 2790; gy += 30) {
    for (let gx = 80; gx < 2950; gx += 30) {
      const x = gx + frnd(-12, 12), y = gy + frnd(-10, 10);
      if (inZones(x, y, Z, 14)) continue;
      const dens = 0.07 + (distToPolyline(x, y, FISLE) < 140 ? 0.24 : 0);
      if (RF() > dens) continue;
      if (fres.some(([a, b, rr]) => Math.hypot(a - x, (b - y) * 1.6) < rr) || reserved.some(([a, b, rr]) => Math.hypot(a - x, (b - y) * 1.6) < rr)) continue;
      if (!insideF(x, y, 24) || nearRoad(x, y, 26)) continue;
      const u = RF();
      put(u < 0.34 ? "cactus" : u < 0.56 ? "cactus2" : u < 0.8 ? "rockR" : "shrubF", x, y, frnd(0.85, 1.15));
    }
  }
  // Send Town: planter trees (thick in the parks and along the coast), benches, stalls, billboards
  const townProps = [];
  {
    const placed = [];
    const freeT = (x, y, r) => [[0, 0], [r, 0], [-r, 0], [0, r * 0.5], [0, -r * 0.5]].every(([dx, dy]) => !inZones(x + dx, y + dy, Z, 8) && insideT(x + dx, y + dy, 22) && !nearRoad(x + dx, y + dy, 22) && !tres.some(([a, b, rr]) => Math.hypot(a - x - dx, (b - y - dy) * 2) < rr));
    const inPark = (x, y) => park.some(([a, b, rx, ry]) => Math.abs(x - a) / rx + Math.abs(y - b) / ry < 0.86);
    for (let gy = 600; gy < 2180; gy += 30) {
      for (let gx = 3100; gx < 4110; gx += 30) {
        const x = gx + trnd(-11, 11), y = gy + trnd(-9, 9);
        const lawn = inPark(x, y), coast = distToPolyline(x, y, TISLE) < 110;
        if (RT() > (lawn ? 0.4 : coast ? 0.24 : 0.13)) continue;
        const u = RT();
        const name = lawn ? (u < 0.5 ? "treeT" : u < 0.82 ? "treeT2" : "benchT") : coast ? (u < 0.6 ? "treeT" : "treeT2") : u < 0.42 ? "treeT" : u < 0.62 ? "treeT2" : u < 0.74 ? "stallT" : u < 0.86 ? "stallT2" : u < 0.93 ? "benchT" : u < 0.97 ? "boardT" : "boardT2";
        const big = /stall|board/.test(name);
        if (placed.some(([a, b]) => Math.hypot(a - x, (b - y) * 1.6) < (big ? 54 : 30))) continue;
        if (!(lawn ? insideT(x, y, 10) && !nearRoad(x, y, 20) && !inZones(x, y, Z, 8) : freeT(x, y, big ? 22 : 12))) continue;
        placed.push([x, y]);
        townProps.push([x, y]);
        put(name, x, y, trnd(0.9, 1.05));
      }
    }
  }
  // fences around fields, banners in the Kingdom
  for (const [x, y] of fencePlan) put("fenceY", x, y);
  for (const r of roadPts) {
    const mid = r.pts[12];
    if (regionOf(mid[0], mid[1]) !== "kingdom") continue;
    const [x, y] = r.pts[9], [x2, y2] = r.pts[10], l = Math.hypot(x2 - x, y2 - y) || 1;
    const bx = x + ((y2 - y) / l) * 22, by = y - ((x2 - x) / l) * 22;
    if (!inZones(bx, by, Z, 4) && !lampSpots.some(([a, b]) => Math.hypot(a - bx, b - by) < 40)) put(R() < 0.5 ? "bannerR" : "bannerP", bx, by);
  }
  // neon signs along the Frontier's streets
  for (const r of roadPts) {
    if (townRoad(r.a, r.b)) continue;
    const mid = r.pts[12];
    if (regionOf(mid[0], mid[1]) !== "frontier") continue;
    const [x, y] = r.pts[15], [x2, y2] = r.pts[16], l = Math.hypot(x2 - x, y2 - y) || 1;
    const bx = x - ((y2 - y) / l) * 22, by = y + ((x2 - x) / l) * 22;
    if (!inZones(bx, by, Z, 4) && insideF(bx, by, 10) && !lampSpots.some(([a, b]) => Math.hypot(a - bx, b - by) < 40) && !fres.some(([a, b, rr]) => Math.hypot(a - bx, (b - by) * 1.6) < rr)) put(RF() < 0.5 ? "signF" : "signF2", bx, by);
  }
  items.sort((a, b) => a.y - b.y);
  // the windmill (animated, drawn inline)
  const wm = kit({ seed: 21 });
  windmill(wm);
  L.push(`<!--props--><g class="map-props">${items.map((i) => i.s).join("")}</g><!--/props-->`);
  L.push(`<!--mills-->`, wm.defs(), `<g class="map-windmill" transform="translate(${WINDMILL[0]} ${WINDMILL[1]})">${wm.body()}</g>`);
  for (const [x, y] of pumps) {
    const wp = kit({ seed: 23 });
    windpump(wp);
    L.push(wp.defs(), `<g class="map-windpump" transform="translate(${r1(x)} ${r1(y)})">${wp.body()}</g>`);
  }
  L.push(`<!--/mills-->`);
  // make every kit-made id unique per drawTerrain() call too
  const uniq = (str) => str.replace(/(id="|url\(#|href="#)(sa[0-9a-z]+)/g, "$1§$2");
  return {
    layer: uniq(L.join("")), defs: uniq(defs.join("")), lamps: lampSpots, isle, fisle, tisle, pisle,
    rims: [shift(58), dPts(fisle.map(([x, y]) => [x, y + 58]), true), tshift(58), pshift(48)], // the coasts' neon edges, relit over the night tint
    lands: [isleD, fisleD, tisleD, pisleD], // the isles' tops: the relit edges are masked off them (only the cliffs' feet glow)
    // where the living map (life.js) puts its moving parts
    spots: { windmill: WINDMILL, pumps, ponds, fields: fieldSpots, cottages, river, roads: roadPts, strait: STRAIT, mesas: fres, isle, fisle, tisle, pisle, parks: park, plazaSquare: tres[0] ?? null, townProps },
  };
}

/** The whole map backdrop as one SVG. */
export function drawTerrain({ width = MAP.width, height = MAP.height, time = 0.42, roads = true, props = true, mills = true, sky = true } = {}) {
  if (!STATIC) STATIC = buildStatic();
  const id = "tm" + (++N).toString(36);
  const w = phase(time);
  const sea = [0, 1].map((i) => blend(w, (t) => t.sea[i]));
  const glowA = blendN(w, (t) => t.glow);
  let layer = STATIC.layer;
  if (!roads) layer = layer.replace(/<!--roads-->[\s\S]*?<!--\/roads-->/, "");
  if (!props) layer = layer.replace(/<!--props-->[\s\S]*?<!--\/props-->/, "");
  if (!mills) layer = layer.replace(/<!--mills-->[\s\S]*?<!--\/mills-->/, "");
  const R = rng(77);
  let stars = "";
  if (w.night + w.dusk > 0.05) {
    for (let i = 0; i < 120; i++) {
      const x = R() * MAP.width, y = R() * MAP.height;
      if (inPoly(x, y - 70, STATIC.isle) || inPoly(x, y - 70, STATIC.fisle) || inPoly(x, y - 70, STATIC.tisle) || (STATIC.pisle && inPoly(x, y - 40, STATIC.pisle))) continue;
      stars += `M${r1(x)} ${r1(y)}h.1`;
    }
  }
  const glowAt = (pick) => STATIC.lamps.filter(pick).map(([x, y]) => `<ellipse cx="${r1(x)}" cy="${r1(y - 30)}" rx="34" ry="26"/><ellipse cx="${r1(x)}" cy="${r1(y - 2)}" rx="30" ry="12"/>`).join("");
  const lampGlow = glowAt((l) => l[2] === false), neonGlow = glowAt((l) => l[2] === true), limeGlow = glowAt((l) => l[2] === "lime");
  const clouds = CLOUDS
    .map(([x, y, s], i) => `<g transform="translate(${x} ${y}) scale(${s})"><use href="#${id}p-cloud" class="anim-drift" style="animation-delay:-${i * 9}s"/></g>`).join("");
  const birds = [[1040, 230], [2200, 330], [420, 1240], [2620, 1180], [1150, 1880], [2860, 2450], [3600, 420], [3250, 2420]].map(([x, y], i) => `<use href="#${id}p-bird" x="${x}" y="${y}" class="anim-bob" style="animation-delay:-${i}s"/>`).join("");
  // the sea's light and the vignette keep their shape across the map's width, stretched over its height
  const cx = MAP.width / 2, cy = MAP.height / 2, wk = MAP.width / 3000;
  const stretch = `gradientTransform="translate(${cx} ${cy}) scale(1 ${r1((MAP.height / 1800 / wk) * 1000) / 1000}) translate(${-cx} ${-cy})"`;
  const sx = width / MAP.width, sy = height / MAP.height;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="terrain" data-time="${time}">` +
    `<defs>${STATIC.defs.replaceAll("§", id)}` +
    `<radialGradient id="${id}sea" cx="${cx}" cy="${cy}" r="${r1(1700 * wk)}" gradientUnits="userSpaceOnUse" ${stretch}><stop offset="0" stop-color="${sea[0]}"/><stop offset="1" stop-color="${sea[1]}"/></radialGradient>` +
    `<radialGradient id="${id}glow"><stop offset="0" stop-color="${C.gold}" stop-opacity=".8"/><stop offset=".5" stop-color="${C.gold}" stop-opacity=".25"/><stop offset="1" stop-color="${C.gold}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}neon"><stop offset="0" stop-color="${PINK}" stop-opacity=".85"/><stop offset=".5" stop-color="${PINK}" stop-opacity=".28"/><stop offset="1" stop-color="${PINK}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}aura"><stop offset="0" stop-color="${C.dia}" stop-opacity=".75"/><stop offset=".45" stop-color="${C.lime2}" stop-opacity=".18"/><stop offset="1" stop-color="${C.lime2}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}lime"><stop offset="0" stop-color="${C.lime2}" stop-opacity=".7"/><stop offset=".5" stop-color="${C.lime2}" stop-opacity=".22"/><stop offset="1" stop-color="${C.lime2}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}vig" cx="${cx}" cy="${cy}" r="${r1(1750 * wk)}" gradientUnits="userSpaceOnUse" ${stretch}><stop offset=".6" stop-color="${INK}" stop-opacity="0"/><stop offset="1" stop-color="${INK}" stop-opacity=".7"/></radialGradient>` +
    `</defs><g transform="scale(${r1(sx * 1000) / 1000} ${r1(sy * 1000) / 1000})">` +
    `<rect width="${MAP.width}" height="${MAP.height}" fill="url(#${id}sea)"/>` +
    (stars ? `<path d="${stars}" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" opacity="${(0.15 + 0.75 * w.night).toFixed(2)}" class="anim-glow" style="animation-duration:4s"/>` : "") +
    layer.replaceAll("§", id) +
    `<ellipse cx="1500" cy="300" rx="520" ry="380" fill="url(#${id}aura)" opacity="${(0.35 + 0.5 * glowA).toFixed(2)}" class="anim-glow" style="animation-duration:5s"/>` +
    (sky ? `<g class="map-sky">${clouds}${birds}</g>` : "") +
    tintOverlay({ time }).replace(/ transform="scale\([^)]*\)"/, "") +
    `<g fill="url(#${id}glow)" opacity="${(glowA * 0.95).toFixed(2)}" class="map-lamp-glow">${lampGlow}</g>` +
    (w.night + w.dusk > 0.05
      ? `<clipPath id="${id}rim"><path clip-rule="evenodd" d="M0 0H${MAP.width}V${MAP.height}H0Z${STATIC.lands.join("")}"/></clipPath>` +
        `<g fill="none" opacity="${Math.min(1, (w.night + w.dusk * 0.6) * 0.95).toFixed(2)}" class="map-rim-glow" clip-path="url(#${id}rim)"><path d="${STATIC.rims[0]}" stroke="${C.lime2}" stroke-width="12" opacity=".22"/><path d="${STATIC.rims[0]}" stroke="${C.lime2}" stroke-width="2.6"/><path d="${STATIC.rims[1]}" stroke="${PINK}" stroke-width="12" opacity=".24"/><path d="${STATIC.rims[1]}" stroke="${PINK}" stroke-width="2.6"/><path d="${STATIC.rims[2]}" stroke="${C.gold}" stroke-width="12" opacity=".24"/><path d="${STATIC.rims[2]}" stroke="${C.gold}" stroke-width="2.6"/>${STATIC.rims[3] ? `<path d="${STATIC.rims[3]}" stroke="${C.gold}" stroke-width="10" opacity=".28"/><path d="${STATIC.rims[3]}" stroke="${C.gold}" stroke-width="2.2"/>` : ""}</g>`
      : "") +
    (neonGlow ? `<g fill="url(#${id}neon)" opacity="${(0.2 + glowA * 0.8).toFixed(2)}" class="map-lamp-glow">${neonGlow}</g>` : "") +
    (limeGlow ? `<g fill="url(#${id}lime)" opacity="${(0.2 + glowA * 0.8).toFixed(2)}" class="map-lamp-glow">${limeGlow}</g>` : "") +
    `<rect width="${MAP.width}" height="${MAP.height}" fill="url(#${id}vig)" pointer-events="none"/>` +
    `</g></svg>`
  );
}

/** Where the clouds hang over the sea: [x, y, scale] (life.js drifts them; drawTerrain's still sky uses them too). */
export const CLOUDS = [[180, 70, 1.3], [760, 40, 1.1], [2240, 54, 1.4], [2820, 120, 1], [90, 1640, 1.2], [2700, 1790, 1.1], [1020, 1850, 1], [60, 2760, 1.2], [2380, 2850, 1.1], [3420, 330, 1.2], [4080, 1240, 1], [3700, 2520, 1.3]];

// ---------------------------------------------------------------- PROPS: small standalone SVGs
function propSVG(fn, seed) {
  const k = propKit(fn, seed);
  const body = k.body();
  const [x0, y0, x1, y1] = svgBounds(`<g>${body}</g>`).map((v, i) => (i < 2 ? Math.floor(v) - 2 : Math.ceil(v) + 2));
  const w = x1 - x0, h = y1 - y0;
  return { w, h, anchor: [+(-x0 / w).toFixed(4), +(-y0 / h).toFixed(4)], svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}">${k.defs()}${body}</svg>` };
}
/** Small scatterable props: { w, h, anchor: [fx, fy] (ground point), svg }. */
export const PROPS = Object.fromEntries(
  [
    ["tree", VARIANTS.treeV], ["treeDark", VARIANTS.treeK], ["pine", VARIANTS.pine], ["blossom", VARIANTS.blossom], ["autumn", VARIANTS.autumn],
    ["bush", VARIANTS.bush], ["rock", VARIANTS.rock], ["rockDark", VARIANTS.rockF], ["crystal", VARIANTS.crystal], ["crystalLime", VARIANTS.crystalL],
    ["lamp", VARIANTS.lamp], ["fence", VARIANTS.fenceX], ["fenceY", VARIANTS.fenceY], ["banner", VARIANTS.bannerR], ["flowers", VARIANTS.flowers],
    ["cloud", VARIANTS.cloud], ["bird", VARIANTS.bird], ["windmill", windmill],
    ["cactus", VARIANTS.cactus], ["rockRed", VARIANTS.rockR], ["lampNeon", VARIANTS.lampF], ["shack", VARIANTS.shackF], ["adobe", VARIANTS.adobeF], ["waterTower", VARIANTS.towerF], ["windpump", windpump],
  ].map(([n, fn], i) => {
    let cached = null;
    return [n, { get w() { return (cached ??= propSVG(fn, 40 + i)).w; }, get h() { return (cached ??= propSVG(fn, 40 + i)).h; }, get anchor() { return (cached ??= propSVG(fn, 40 + i)).anchor; }, get svg() { return (cached ??= propSVG(fn, 40 + i)).svg; } }];
  }),
);

// ---------------------------------------------------------------- for the living map (life.js) and the world map
/** Where the land's moving parts belong: the windmill, pumps, ponds, fields, cottages, the river, the roads. */
export function terrainSpots() {
  if (!STATIC) STATIC = buildStatic();
  return STATIC.spots;
}
/** The sampled curve of the road between two places (as terrain.js draws it), or null. */
export function roadPoints(a, b) {
  const r = terrainSpots().roads.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a));
  return r ? (r.a === a ? r.pts : [...r.pts].reverse()) : null;
}
/** The windmill and wind pumps split into a still body and turning sails, for the living map. */
export function millParts() {
  const body = (fn, seed) => { const k = kit({ seed }); fn(k, "body"); return k; };
  const sails = (fn, seed, hub) => { const k = kit({ seed }); fn(k, hub); return k; };
  return {
    windmill: { body: body(windmill, 21), sails: sails(millBlades, 22, MILL_HUB), hub: MILL_HUB },
    pump: { body: body(windpump, 23), sails: sails(pumpWheel, 24, PUMP_HUB), hub: PUMP_HUB },
  };
}

let paintSeq = 0;
/**
 * Paints the terrain into `el` as one static picture (an <img> of the SVG): the map's backdrop
 * never animates, so the browser rasterises it once per zoom instead of repainting thousands of
 * shapes every frame. The windmill, pumps, clouds and birds move in life.js instead.
 * The old picture stays until the new one is decoded (no flash between day and night).
 */
export async function paintTerrain(el, { width = MAP.width, height = MAP.height, time = 0.42 } = {}) {
  const seq = ++paintSeq;
  const svg = drawTerrain({ width, height, time, mills: false, sky: false });
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const img = new Image(width, height);
  img.className = "terrain-img";
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  img.src = url;
  try {
    await img.decode();
  } catch {}
  if (seq !== paintSeq || !el.isConnected) return URL.revokeObjectURL(url);
  const old = el.querySelector("img.terrain-img");
  el.replaceChildren(img);
  if (old?.src?.startsWith("blob:")) URL.revokeObjectURL(old.src);
}
