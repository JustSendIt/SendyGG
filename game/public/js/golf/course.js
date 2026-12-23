// Send Golf's course (UNIVERSE.md §4 "Send Golf"): eighteen original holes, par 72, about 6,300 m, on their own island
// (the /golf page; the Universe's Send Golf Clubhouse tees you off there). Pure maths, shared by the page (it draws it),
// the server (game/meta/golf.mjs plays every shot on it) and the tests.
//
// Two rows of nine corridors, 125 m wide side by side, the holes going out and back: the front nine in the south row,
// the back nine in the north. Each hole is a tee, a dogleg corner and a green; along its line run the fairway and the
// first cut, then rough, then deep rough with trees on the corridor's edges; bunkers, water, extra trees and white stakes
// (out of bounds) stand where its spec says. A point's lie and height come from the hole whose corridor it's in.
//
//   const C = buildCourse();   C.lieAt(x, z) → "tee" | "fairway" | "first" | "rough" | "deep" | "bunker" | "water" | "fringe" | "green" | "ob"
//   C.heightAt(x, z), C.normalAt(x, z), C.holes[i] ({ n, name, par, length, tee, green, pin, line… }), C.treesNear(x, z, r)
import { smooth, mulberry as rng } from "../helpers.js";

export const COURSE_VERSION = 1;
export const CORRIDOR = 125, ROW = [40, 640], BOUNDS = { x0: -575, x1: 575, z0: -665, z1: 665 };
export const CUP = 0.054; // the hole's radius (4.25 in)

// name, par, length (m along its line), corner (fraction), green offset (m, + right), tee and green heights (m),
// fairway half width, the green's half sizes (along, across), the pin (along, across from the green's middle),
// the green's tilt (rise per m toward its back) and a hump [along, across, radius, height]; then its hazards:
// b: bunkers [s, v, r] (s: fraction along, v: m right), gb: greenside bunkers [angle°, r] (0° short of the green),
// w: water [s, v, along, across], t: tree clusters [s, v, n], ob: white stakes [side, v]
const H = (name, par, length, corner, off, tee, green, fw, gs, pin, tilt, hump, extra = {}) => ({ name, par, length, corner, off, eTee: tee, eGreen: green, fw, gs, pinAt: pin, tilt, hump, b: [], gb: [], w: [], t: [], ob: null, ...extra });
export const HOLES_SPEC = [
  H("Send Genesis", 4, 365, 0.62, 14, 3, 2, 17, [15, 12], [3, -2], 0.02, [-4, 4, 5, 0.25], { b: [[0.6, -19, 7]], gb: [[150, 5], [210, 4.5]] }),
  H("Send Diamond", 5, 505, 0.55, -36, 1, 4, 16, [17, 13], [-5, 3], 0.018, [5, -3, 6, 0.3], { b: [[0.5, 20, 8], [0.8, -14, 6]], w: [[0.48, 34, 70, 18]], gb: [[30, 5]] }),
  H("Send Gully", 3, 165, 1, 0, 6, 1, 0, [14, 12], [2, 3], 0.022, [3, -4, 5, 0.2], { w: [[0.62, 0, 46, 30]], gb: [[110, 4.5], [250, 4.5]] }),
  H("Send Ridge", 4, 390, 0.6, 30, 9, 3, 16, [15, 11], [-3, -3], 0.02, [0, 5, 6, 0.3], { t: [[0.58, 16, 7]], b: [[0.62, -18, 7]], gb: [[200, 5]] }),
  H("Send Moon", 4, 345, 0.7, -10, 1, 7, 18, [14, 12], [4, 1], 0.03, [-3, -3, 5, 0.35], { b: [[0.82, 15, 6]], gb: [[90, 5], [270, 5]] }),
  H("Send Whale", 5, 520, 0.5, 24, 2, 1, 17, [18, 14], [6, -4], 0.015, [-5, 5, 7, 0.3], { w: [[0.35, -32, 160, 22], [0.93, -18, 30, 22]], b: [[0.62, 21, 9]], gb: [[180, 5]] }),
  H("Send Apes", 3, 185, 1, 0, 8, 2, 0, [15, 13], [-3, -3], 0.02, [4, 4, 5, 0.25], { gb: [[30, 4.5], [110, 4], [180, 4.5], [250, 4], [330, 4.5]] }),
  H("Send Keep", 4, 410, 0.55, -18, 2, 3, 15, [15, 12], [4, 3], 0.02, [-3, -4, 6, 0.3], { b: [[0.58, -17, 7], [0.6, 18, 7]], gb: [[60, 5], [300, 5]] }),
  H("Send Mempool", 4, 380, 0.55, -32, 3, 2, 16, [15, 12], [-2, 3], 0.02, [3, 4, 5, 0.25], { ob: [1, 38], t: [[0.55, -18, 8]], gb: [[140, 5]] }),
  H("Send Node", 4, 375, 0.65, 12, 2, 3, 17, [15, 12], [3, 2], 0.02, [-4, -3, 6, 0.3], { b: [[0.64, 18, 7], [0.66, -20, 6]], gb: [[220, 5]] }),
  H("Send Hodl", 3, 145, 1, 0, 4, 1, 0, [12, 11], [1, -2], 0.018, [2, 3, 4, 0.2], { w: [[0.97, 0, 52, 44]], gb: [[300, 3.5]] }),
  H("Send Bull", 5, 540, 0.6, 18, 10, 1, 18, [17, 13], [-5, -3], 0.016, [5, 4, 7, 0.3], { b: [[0.7, 0, 10], [0.48, -20, 8]], gb: [[60, 5], [160, 5]] }),
  H("Send Bear", 4, 420, 0.6, -14, 1, 8, 15, [15, 12], [4, -2], 0.028, [-3, 4, 6, 0.35], { b: [[0.6, 17, 7]], gb: [[0, 5], [120, 5], [240, 5]] }),
  H("Send Lambo", 4, 335, 0.7, 20, 4, 2, 15, [14, 11], [-2, 2], 0.022, [3, -3, 5, 0.25], { w: [[0.55, -28, 120, 20]], gb: [[90, 5], [270, 4]] }),
  H("Send Laser", 5, 480, 0.5, 34, 3, 2, 17, [17, 13], [5, 4], 0.016, [-5, -4, 6, 0.3], { w: [[0.6, 30, 60, 26]], b: [[0.45, -20, 8]], gb: [[200, 5]] }),
  H("Send Garden", 3, 175, 1, 0, 7, 3, 0, [14, 12], [-3, 2], 0.022, [3, -3, 5, 0.25], { gb: [[60, 5], [150, 4.5], [300, 5]] }),
  H("Send Sats", 4, 395, 0.6, -12, 2, 2, 14, [15, 11], [3, -3], 0.02, [-4, 3, 5, 0.3], { t: [[0.5, 15, 6], [0.62, -15, 6]], gb: [[100, 5], [260, 5]] }),
  H("Full Send", 4, 430, 0.62, -20, 6, 2, 17, [16, 13], [-4, -3], 0.02, [4, 5, 6, 0.3], { w: [[0.16, 0, 46, 60]], b: [[0.66, 19, 8]], gb: [[45, 5], [315, 5]] }),
];

/** The course: every hole laid out in the world, and the lie, height and trees anywhere on it. */
export function buildCourse() {
  const holes = HOLES_SPEC.map((sp, i) => layHole(sp, i));
  const trees = [];
  holes.forEach((h, i) => plantTrees(h, i, trees));
  // trees by 20 m cells (the physics asks what's near the ball)
  const cells = new Map();
  trees.forEach((t, k) => {
    const key = `${Math.floor(t.x / 20)},${Math.floor(t.z / 20)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(k);
  });
  const treesNear = (x, z, r = 10) => {
    const out = [];
    for (let i = Math.floor((x - r) / 20); i <= Math.floor((x + r) / 20); i++)
      for (let j = Math.floor((z - r) / 20); j <= Math.floor((z + r) / 20); j++) for (const k of cells.get(`${i},${j}`) ?? []) out.push(trees[k]);
    return out;
  };
  const holeAt = (x, z) => {
    const row = z > 0 ? 0 : 1, c = Math.max(0, Math.min(8, Math.round((x + 500) / CORRIDOR)));
    return holes[row === 0 ? c : 9 + (8 - c)];
  };
  const C = {
    version: COURSE_VERSION,
    holes,
    trees,
    treesNear,
    holeAt,
    par: holes.reduce((s, h) => s + h.par, 0),
    lieAt(x, z) {
      if (x < BOUNDS.x0 || x > BOUNDS.x1 || z < BOUNDS.z0 || z > BOUNDS.z1) return "ob";
      return lieOn(holeAt(x, z), x, z);
    },
    heightAt(x, z) {
      return groundOn(holeAt(x, z), x, z);
    },
    normalAt(x, z, e = 0.25) {
      const hx = C.heightAt(x + e, z) - C.heightAt(x - e, z), hz = C.heightAt(x, z + e) - C.heightAt(x, z - e), n = Math.hypot(hx, 2 * e, hz);
      return [-hx / n, (2 * e) / n, -hz / n];
    },
  };
  return C;
}

// --- a hole ------------------------------------------------------------------------------------------------------
function layHole(sp, i) {
  const row = i < 9 ? 0 : 1, col = row === 0 ? i : 8 - (i - 9), cx = -500 + col * CORRIDOR;
  // odd holes of a row go north (-z), even ones south; the front nine's row is z > 0
  const north = (i % 2 === 0) === (row === 0), hz = north ? -1 : 1;
  // a northbound hole tees off at its row's south end, a southbound one at the north end, 10 m in
  const south = row === 0 ? ROW[1] - 10 : -ROW[0] - 10, northEnd = row === 0 ? ROW[0] + 10 : -ROW[1] + 10;
  // the line: the tee, the corner along the heading, the green off to the side (the corridor's middle between them)
  const a = sp.corner * sp.length, b = sp.length - a, along2 = Math.sqrt(Math.max(1, b * b - sp.off * sp.off));
  const sideX = north ? 1 : -1; // facing north the right hand is +x, facing south it's -x
  const tee = { x: cx - (sp.off / 2) * sideX, z: north ? south : northEnd };
  const right = [sideX, 0];
  const corner = { x: tee.x, z: tee.z + hz * a };
  const green = { x: corner.x + right[0] * sp.off, z: corner.z + hz * along2 };
  const line = [tee, corner, green].filter((p, k, arr) => k === 0 || Math.hypot(p.x - arr[k - 1].x, p.z - arr[k - 1].z) > 0.5);
  const segs = [];
  let L = 0;
  for (let k = 1; k < line.length; k++) {
    const p = line[k - 1], q = line[k], len = Math.hypot(q.x - p.x, q.z - p.z);
    segs.push({ p, q, len, s0: L, ux: (q.x - p.x) / len, uz: (q.z - p.z) / len });
    L += len;
  }
  const last = segs[segs.length - 1];
  // the green's frame: along the final leg (u), across it (v: right)
  const gu = [last.ux, last.uz], gv = [-last.uz, last.ux];
  const h = { n: i + 1, name: sp.name, par: sp.par, length: Math.round(L), spec: sp, row, col, cx, north, hz, tee, corner, green, line, segs, L, gu, gv, eTee: sp.eTee, eGreen: sp.eGreen };
  h.pin = { x: green.x + gu[0] * sp.pinAt[0] + gv[0] * sp.pinAt[1], z: green.z + gu[1] * sp.pinAt[0] + gv[1] * sp.pinAt[1] };
  h.title = `${i + 1} · ${sp.name}`;
  // hazards in the world
  const at = (s, v) => pointAt(h, s * L, v);
  h.bunkers = sp.b.map(([s, v, r]) => ({ ...at(s, v), r, rz: r * 0.7 }));
  for (const [deg, r] of sp.gb) {
    const ang = (deg * Math.PI) / 180, du = -Math.cos(ang), dv = Math.sin(ang), d = 1 + 0.25 + r * 0.55;
    h.bunkers.push({ x: green.x + gu[0] * du * sp.gs[0] * d + gv[0] * dv * sp.gs[1] * d, z: green.z + gu[1] * du * sp.gs[0] * d + gv[1] * dv * sp.gs[1] * d, r, rz: r * 0.75, green: true });
  }
  h.water = sp.w.map(([s, v, ra, rv]) => {
    const p = at(s, v), seg = segAt(h, s * L);
    return { x: p.x, z: p.z, ra: ra / 2, rv: rv / 2, ux: seg.ux, uz: seg.uz };
  });
  h.ob = sp.ob ? { side: sp.ob[0], v: sp.ob[1] } : null;
  return h;
}
const segAt = (h, s) => h.segs.find((g) => s <= g.s0 + g.len) ?? h.segs[h.segs.length - 1];
/** The point s metres along a hole's line and v metres to its right. */
export function pointAt(h, s, v = 0) {
  const g = segAt(h, Math.max(0, Math.min(h.L, s))), t = Math.max(0, Math.min(h.L, s)) - g.s0;
  const right = [-g.uz, g.ux];
  return { x: g.p.x + g.ux * t + right[0] * v, z: g.p.z + g.uz * t + right[1] * v };
}
/** (x, z) in a hole's terms: s along its line (clamped to it), v to its right (signed), and d the distance to the line. */
export function onLine(h, x, z) {
  let best = { s: 0, v: 1e9, d: 1e9 };
  for (const g of h.segs) {
    const t = Math.max(0, Math.min(g.len, (x - g.p.x) * g.ux + (z - g.p.z) * g.uz));
    const px = g.p.x + g.ux * t, pz = g.p.z + g.uz * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { s: g.s0 + t, v: (x - px) * -g.uz + (z - pz) * g.ux, d, along: (x - g.p.x) * g.ux + (z - g.p.z) * g.uz - t };
  }
  return best;
}
const inEllipse = (x, z, cx, cz, ux, uz, ra, rv) => {
  const dx = x - cx, dz = z - cz, a = dx * ux + dz * uz, b = dx * -uz + dz * ux;
  return (a / ra) ** 2 + (b / rv) ** 2;
};
/** The green's own measure at (x, z): < 1 on the green, < (1 + 1.6/size)² on its fringe. */
function greenK(h, x, z) {
  const [ra, rv] = h.spec.gs;
  return inEllipse(x, z, h.green.x, h.green.z, h.gu[0], h.gu[1], ra, rv);
}
function lieOn(h, x, z) {
  const sp = h.spec, q = onLine(h, x, z);
  if (h.ob && Math.sign(q.v) === h.ob.side && Math.abs(q.v) > h.ob.v) return "ob";
  // the green and its fringe first (an island green stands in its pond)
  const gk = greenK(h, x, z);
  if (gk < 1) return "green";
  if (gk < (1 + 1.6 / Math.min(...sp.gs)) ** 2) return "fringe";
  for (const w of h.water) if (inEllipse(x, z, w.x, w.z, w.ux, w.uz, w.ra, w.rv) < 1) return "water";
  for (const b of h.bunkers) if (inEllipse(x, z, b.x, b.z, h.gu[0], h.gu[1], b.r, b.rz) < 1) return "bunker";
  if (Math.hypot(x - h.tee.x, z - h.tee.z) < 6) return "tee";
  // the fairway starts out where a drive lands (par 3s: only a short approach before the green)
  const fw = sp.fw, start = sp.par === 3 ? h.L - sp.gs[0] - 22 : Math.min(140, h.L * 0.32), end = h.L - sp.gs[0] * 0.6;
  if (fw > 0 && q.s > start && q.s < end && q.d < fw + 1.5 * Math.sin(q.s / 23)) return "fairway";
  if (sp.par === 3 && q.s > start && q.s < end && q.d < 9) return "fairway";
  if (q.d < (fw || 9) + 3) return "first";
  if (q.d < 34) return "rough";
  return "deep";
}
const base = (x, z) => 2.4 * Math.sin(x / 97 + 0.3) * Math.cos(z / 131) + 1.7 * Math.sin((x + z) / 173) + 1.1 * Math.cos(x / 61 - z / 89);
function groundOn(h, x, z) {
  const sp = h.spec, q = onLine(h, x, z);
  // the hole's own rise from tee to green, faded out to its corridor's edges and its row's ends
  const t = smooth(0.05, 0.95, q.s / h.L), e = sp.eTee + (sp.eGreen - sp.eTee) * t;
  const zRow = h.row === 0 ? z : -z, endFade = smooth(ROW[0] - 30, ROW[0] + 10, zRow) * (1 - smooth(ROW[1] - 10, ROW[1] + 25, zRow));
  const w = (1 - smooth(36, 61, Math.abs(q.v))) * endFade;
  let y = base(x, z) * (1 - 0.6 * w) + e * w;
  // the tee box: flat and a little raised
  const td = Math.hypot(x - h.tee.x, z - h.tee.z);
  if (td < 9) y += (1 - smooth(5, 9, td)) * 0.4;
  // the green: its own tilt and hump, blended in over the fringe
  const gk = greenK(h, x, z);
  if (gk < 2.4) {
    const g0 = base(h.green.x, h.green.z) * 0.4 + sp.eGreen;
    const dx = x - h.green.x, dz = z - h.green.z, a = dx * h.gu[0] + dz * h.gu[1], b = dx * h.gv[0] + dz * h.gv[1];
    const [hu, hv, hr, ha] = sp.hump;
    const surf = g0 + sp.tilt * a + ha * Math.exp(-((a - hu) ** 2 + (b - hv) ** 2) / (hr * hr)) + 0.06 * Math.sin(a * 0.4 + b * 0.3);
    const k = 1 - smooth(1, 2.4, gk);
    y = y * (1 - k) + surf * k;
  }
  // bunkers are dug in; ponds lie in their own bowls
  for (const b of h.bunkers) {
    const k = inEllipse(x, z, b.x, b.z, h.gu[0], h.gu[1], b.r, b.rz);
    if (k < 1.6) y -= 0.75 * (1 - smooth(0.4, 1.4, k));
  }
  for (const w2 of h.water) {
    const k = inEllipse(x, z, w2.x, w2.z, w2.ux, w2.uz, w2.ra, w2.rv);
    if (k < 1.5 && gk > 1.5) y -= 1.8 * (1 - smooth(0.6, 1.3, k)); // (not under an island green)
  }
  return y;
}
/** A pond's surface: a little under the ground at its shore. */
export function waterLevel(h, w) {
  return groundOn(h, w.x + w.ux * w.ra * 1.3, w.z + w.uz * w.ra * 1.3) - 0.5;
}

// --- trees -------------------------------------------------------------------------------------------------------
function plantTrees(h, i, out) {
  const r = rng(1000 + i * 77), sp = h.spec;
  const ok = (x, z) => {
    const lie = lieOn(h, x, z);
    return lie === "deep" || lie === "rough";
  };
  // rows down both sides of the corridor
  for (let s = 10; s < h.L + 30; s += 11 + r() * 8)
    for (const side of [-1, 1]) {
      const v = side * (43 + r() * 16), p = pointAt(h, s, v);
      if (ok(p.x, p.z) && Math.abs(p.x - h.cx) < CORRIDOR / 2 - 2) out.push(tree(p, r));
    }
  // the spec's clusters (a dogleg's corner, a narrow chute)
  for (const [s, v, n] of sp.t)
    for (let k = 0; k < n; k++) {
      const p = pointAt(h, s * h.L + (r() - 0.5) * 30, v + Math.sign(v) * r() * 14);
      if (ok(p.x, p.z)) out.push(tree(p, r));
    }
}
function tree(p, r) {
  const pine = r() < 0.55;
  return { x: p.x, z: p.z, trunk: 0.25 + r() * 0.15, h: pine ? 5 + r() * 5 : 3.5 + r() * 3, cr: pine ? 2.6 + r() * 1.4 : 3.6 + r() * 2.2, pine };
}
