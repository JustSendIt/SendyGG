// The thirty places as what they are (royale/pois.js lays each out in boxes, posts and shapes: the walls you hit and the
// floors you stand on; trim.js trims whatever is a wall, a stair or a car): a rocket's round hull over its two flat sides,
// a galleon's planking, a Ferris wheel's cars, lava over black rock. Each skips the parts of its layout it draws itself and
// keeps to their size, so what stops you is what you see. Its frame is the layout's: (0, 0) its middle, its ground at y 0.
//
//   DRESS[id](D)     D: the kit below (dresser()), and D.def the layout ({ boxes, posts, marks })
import * as THREE from "three";
import { canvasTex, paintGeo } from "../../racing/build.js";
import { fbm } from "../nature.js";
import { TEX } from "./arena-tex.js";
import { MATS, STEP, TREAD } from "./arenas/kit.js";
import { faced, rockBox, softBox, stone, turned } from "./solids.js";
import { slab, wheel } from "./trim.js";

const PI = Math.PI, TAU = PI * 2, v3 = (p) => new THREE.Vector3(...p), E3 = new THREE.Euler();
const LIME = "#c6f000", GREEN = "#137a35", INK = "#0c1a10", PEARL = "#f3f1ea", GOLD = "#e2b65a", STEEL = "#aab1b8", DARK = "#2a2f34";
export const h1 = (i, k = 0) => { const s = Math.sin(i * 127.1 + k * 311.7 + 4.2) * 43758.5453; return s - Math.floor(s); };
const GRAINED = new Set(["wood", "metal", "painted"]);
export const LAVA = { uT: { value: 0 } };

export function dresser(def, { phone = false } = {}) {
  const parts = [], movers = [], signs = [], late = [], hide = { box: [], post: [], shape: [] };
  const put = (fin, color, g, at, rot, o = {}) => {
    if (!g.attributes.aFace) faced(g, { y0: o.y0 ?? (g.computeBoundingBox(), g.boundingBox.min.y - (at?.[1] > 0.5 ? 1.2 : 0)) });
    paintGeo(g, color);
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(E3.set(...rot)));
    if (at) g.translate(...at);
    if (GRAINED.has(fin)) { // (which way its grain runs: along the longest way through it)
      g.computeBoundingBox();
      const b = g.boundingBox, l = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z], F = g.attributes.aFace.array, k = -(1 + l.indexOf(Math.max(...l)));
      for (let i = 0; i < F.length; i += 3) F[i] = k;
    }
    (o.into ?? parts).push([fin, g]);
    return g;
  };
  const seg = (r) => Math.max(8, Math.min(phone ? 20 : 48, Math.round(10 + r * 14)));
  const D = {
    def, parts, movers, signs, late, phone, put,
    /** Leaves part of the layout undrawn: a box by (b, name), a post by (p, name), a shape by (s). */
    skip(o) { for (const k of Object.keys(o)) hide[k].push(o[k]); return D; },
    hidden: { box: (b) => hide.box.some((f) => f(b, MATS[b[6]])), post: (p) => hide.post.some((f) => f(p, MATS[p[5]])), shape: (s) => hide.shape.some((f) => f(s)) },
    box: (fin, color, at, [w, h, d], o = {}) => put(fin, color, softBox(w, h, d, Math.min(o.r ?? 0.04, 0.45 * Math.min(w, h, d)), o.seg ?? 2), at, o.rot, o),
    turn: (fin, color, at, profile, o = {}) => put(fin, color, turned(profile, o.seg ?? seg(Math.max(...profile.map((p) => p[0]))), o), at, o.rot, o),
    tube: (fin, color, pts, r, o = {}) => put(fin, color, new THREE.TubeGeometry(o.straight || pts.length < 3 ? pts.slice(1).reduce((c, p, i) => (c.add(new THREE.LineCurve3(v3(pts[i]), v3(p))), c), new THREE.CurvePath()) : new THREE.CatmullRomCurve3(pts.map(v3), o.closed, "centripetal"), o.n ?? (pts.length < 3 ? 1 : pts.length * 6), r, o.sides ?? (r > 0.3 ? 14 : 7), o.closed), null, null, o),
    cut: (fin, color, at, pts, depth, o = {}) => put(fin, color, slab(pts.type === "Shape" ? pts : D.shape(pts), depth, Math.min(o.bevel ?? 0.05, depth * 0.45), 2, o.curve ?? 8), at, o.rot, o),
    shape(pts) { const s = new THREE.Shape(); pts.forEach((p, i) => (i ? (p.length > 2 ? s.quadraticCurveTo(p[2], p[3], p[0], p[1]) : s.lineTo(p[0], p[1])) : s.moveTo(p[0], p[1]))); return s; },
    ball(fin, color, at, r, o = {}) { const [x, y, z] = Array.isArray(r) ? r : [r, r, r], s = o.seg ?? seg(Math.max(x, y, z)); return put(fin, color, new THREE.SphereGeometry(1, s, Math.round(s * 0.66)).scale(x, y, z), at, o.rot, o); },
    rock: (box, o = {}) => put(o.fin ?? "rock", o.color ?? "#8a857c", rockBox(box, { seed: Math.round(box[0] * 13 + box[1] * 7), ...o }), null, null),
    /** Loose stones: n of them, r0 … r1 from the middle, the big ones few. */
    stones(n, r0, r1, colors, { seed = 1, small = 0.12, big = 0.5, keep = null } = {}) {
      for (let i = 0; i < (phone ? n * 0.4 : n); i++) {
        const a = h1(i, seed) * TAU, d = r0 + (r1 - r0) * Math.sqrt(h1(i, seed + 1)), x = Math.cos(a) * d, z = Math.sin(a) * d, r = small + (big - small) * h1(i, seed + 2) ** 3;
        if (keep && !keep(x, z, r)) continue;
        put("rock", new THREE.Color(colors[i % colors.length]).multiplyScalar(0.85 + 0.3 * h1(i, seed + 3)), stone(r, { seed: i + seed * 17, flat: 0.55 + 0.3 * h1(i, seed + 4), detail: r > 0.3 ? 3 : 2 }), [x, r * 0.16, z], [0, a * 5, 0]);
      }
      return D;
    },
    /** A lattice mast or boom: four rails between a and b, laced. w: its width. */
    lattice(color, a, b, w = 0.8, { bay = 1.2, fin = "painted", r = 0.05 } = {}) {
      const A = v3(a), B = v3(b), dir = B.clone().sub(A), L = dir.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()), n = Math.max(1, Math.round(L / bay)), to = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(A).toArray(), c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [(x * w) / 2, (z * w) / 2]);
      for (let k = 0; k < 4; k++) {
        const [x, z] = c[k], [x1, z1] = c[(k + 1) % 4];
        D.tube(fin, color, [to(x, 0, z), to(x, L, z)], r);
        for (let i = 0; i < n; i++) { const y0 = (i / n) * L, y1 = ((i + 1) / n) * L, f = (i + k) % 2; D.tube(fin, color, [to(f ? x : x1, y0, f ? z : z1), to(f ? x1 : x, y1, f ? z1 : z)], r * 0.6, { sides: 5 }), D.tube(fin, color, [to(x, y1, z), to(x1, y1, z1)], r * 0.6, { sides: 5 }); }
      }
      return D;
    },
    /** A hull: at(x) → its cross-section, a ring of [z, y] (the same number each time), drawn along x; holes: [x0, x1, test(z, y)]. */
    hull(fin, xs, at, { color, holes = [], inner = null, into } = {}) {
      const rings = xs.map(at), n = rings[0].length, P = [], C = [], U = [], I = [], c = new THREE.Color();
      let run = [0];
      for (let j = 1; j <= n; j++) run.push(run[j - 1] + Math.hypot(rings[0][j % n][0] - rings[0][j - 1][0], rings[0][j % n][1] - rings[0][j - 1][1]));
      xs.forEach((x, i) => { for (let j = 0; j <= n; j++) { const [z, y] = rings[i][j % n]; P.push(x, y, z), U.push(x / 2, run[j] / 2), c.set(typeof color === "function" ? color(x, y, z) : color).toArray(C, C.length); } });
      for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < n; j++) {
        const mx = (xs[i] + xs[i + 1]) / 2, a = rings[i][j], b = rings[i][(j + 1) % n], z = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
        if (holes.some(([x0, x1, f]) => mx > x0 && mx < x1 && f(z, y))) continue;
        const p = i * (n + 1) + j, q = p + 1, r = p + n + 1, s = r + 1;
        I.push(p, s, q, p, r, s);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)), g.setIndex(I), g.computeVertexNormals();
      { // (the seam round it, closed)
        const N = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
        for (let i = 0; i < xs.length; i++) { const p = i * (n + 1), q = p + n; a.fromBufferAttribute(N, p).add(b.fromBufferAttribute(N, q)).normalize(), N.setXYZ(p, a.x, a.y, a.z), N.setXYZ(q, a.x, a.y, a.z); }
      }
      faced(g), (into ?? parts).push([fin, g]);
      if (inner != null) { const k = g.clone(), q = k.index.array, N = k.attributes.normal; for (let i = 0; i < q.length; i += 3) [q[i], q[i + 1]] = [q[i + 1], q[i]]; for (let i = 0; i < N.array.length; i++) N.array[i] *= -1; (into ?? parts).push([inner[0], paintGeo(k, inner[1])]); }
      return g;
    },
    /** A shape in one of the kit's own photo surfaces (brick, tiles, stone …), laid in meters whichever way it faces. */
    laid(name, g, at, rot) {
      if (g.index) g = g.toNonIndexed(), g.computeVertexNormals();
      put(`mat:${name}`, "#ffffff", g, at, rot);
      const P = g.attributes.position, N = g.attributes.normal, U = new Float32Array(P.count * 2), m = TEX[name.split("@")[0]]?.m ?? 2;
      for (let i = 0; i < P.count; i++) { const x = Math.abs(N.getX(i)), y = Math.abs(N.getY(i)), z = Math.abs(N.getZ(i)), top = y > 0.86; (U[i * 2] = (top || z >= x ? P.getX(i) : P.getZ(i)) / m), (U[i * 2 + 1] = (top ? P.getZ(i) : P.getY(i) / Math.max(0.5, Math.hypot(x, z))) / m); }
      g.setAttribute("uv", new THREE.BufferAttribute(U, 2));
      return g;
    },
    /** Something painted: draw(g, w, h) on a canvas (px), stood at `at`, [w, h] meters, facing +z before its turn. glow: lit from behind. */
    sign(at, [w, h], draw, { rot = [0, 0, 0], glow = 0, px = 512, both = false, curve = 0 } = {}) { signs.push({ at, size: [w, h], draw, rot, glow, px, both, curve }); return D; },
    /** Parts that turn about an axis through `at`: fn builds them round the origin. */
    turning(at, axis, speed, fn) { const into = []; fn({ into }), movers.push({ at, axis, speed, parts: into }); return D; },
    /** Lava: a sheet that glows and creeps (g: any geometry). */
    lava: (g) => (parts.push(["lava", paintGeo(g.attributes.aFace ? g : faced(g), "#ffffff")]), D),
  };
  return D;
}

/* ---------- shapes several places share ---------- */
/** A rounded rectangle's ring of [z, y]: half-width a, from y0 to y1, its corners r (r2: the bottom ones). */
export const ringOf = (a, y0, y1, r, r2 = r, zc = 0) => {
  const out = [], q = 6, arc = (cz, cy, rr, from) => { for (let k = 0; k <= q; k++) { const t = from + (k / q) * (PI / 2); out.push([zc + cz + Math.cos(t) * rr, cy + Math.sin(t) * rr]); } };
  arc(a - r, y1 - r, r, 0); for (let k = 1; k < 4; k++) out.push([zc + (a - r) * (1 - k / 2), y1]);
  arc(-a + r, y1 - r, r, PI / 2); for (let k = 1; k < 6; k++) out.push([zc - a, y1 - r - (k / 6) * (y1 - r - y0 - r2)]);
  arc(-a + r2, y0 + r2, r2, PI); arc(a - r2, y0 + r2, r2, PI * 1.5);
  for (let k = 1; k < 6; k++) out.push([zc + a, y0 + r2 + (k / 6) * (y1 - r - y0 - r2)]);
  return out;
};
export const span = (a, b, step, cuts = []) => { const s = new Set([a, b]); const n = Math.max(1, Math.round((b - a) / step)); for (let i = 0; i <= n; i++) s.add(+(a + ((b - a) * i) / n).toFixed(3)); for (const c of cuts) s.add(+c.toFixed(3)); return [...s].sort((p, q) => p - q); };
/** A frame round an opening in a hull's side at z (along x a … b, y0 … y1). */
export const hatch = (D, a, b, y0, y1, z, color = STEEL, r = 0.09) => D.tube("metal", color, [[a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], [a, y0, z]], r, { straight: true, sides: 8, n: 4 });
/** Words on a panel. */
export const words = (text, { bg = null, fg = LIME, font = "italic 900", size = 0.72, sub = "", edge = null } = {}) => (g, w, h) => {
  if (bg) (g.fillStyle = bg), g.fillRect(0, 0, w, h);
  if (edge) (g.strokeStyle = edge), (g.lineWidth = h * 0.05), g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h * 0.88);
  (g.fillStyle = fg), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.font = `${font} ${Math.round(h * (sub ? size * 0.75 : size))}px system-ui, sans-serif`), g.fillText(text, w / 2, h * (sub ? 0.4 : 0.54), w * 0.9);
  if (sub) (g.font = `800 ${Math.round(h * 0.2)}px system-ui, sans-serif`), g.fillText(sub, w / 2, h * 0.8, w * 0.86);
};
/** A lamp on a bracket or a pole: a shade and its bulb. */
export const lamp = (D, x, y, z, color = "#ffe2ae") => { D.turn("painted", DARK, [x, y, z], [[0.2, -0.16], [0.17, 0], [0.05, 0.08], [0, 0.09]], { seg: 14 }), D.ball("glow", color, [x, y - 0.1, z], 0.09, { seg: 10 }); };
export const barrels = (D, list, color = "#7a4a2a") => { for (const [x, z, y = 0] of list) { D.turn("wood", color, [x, y, z], [[0, 0], [0.27, 0], [0.33, 0.25], [0.35, 0.45], [0.33, 0.65], [0.27, 0.9], [0.24, 0.88], [0, 0.88]], { seg: 18 }); for (const t of [0.14, 0.3, 0.6, 0.76]) D.turn("metal", "#5c5f61", [x, y + t, z], [[0.3 + 0.03 * Math.sin(t * 3.4), 0], [0.325 + 0.035 * Math.sin(t * 3.4), 0], [0.325 + 0.035 * Math.sin(t * 3.4), 0.05], [0.3, 0.05]], { seg: 18 }); } };
/** Sprung panels and scraps lying about a wreck. */
export const scrap = (D, n, r0, r1, seed, colors = [STEEL, "#6e757c", "#d8dadb"]) => { for (let i = 0; i < n; i++) { const a = h1(i, seed) * TAU, d = r0 + h1(i, seed + 1) * (r1 - r0), s = 0.3 + h1(i, seed + 2) * 0.7, g = new THREE.PlaneGeometry(s, s * 1.5, 4, 5), P = g.attributes.position; for (let k = 0; k < P.count; k++) P.setZ(k, Math.sin(P.getX(k) * 4 + i) * 0.08 + P.getY(k) ** 2 * 0.2 * (h1(i, 5) - 0.3)); g.computeVertexNormals(); D.put("sheet", colors[i % colors.length], g, [Math.cos(a) * d, 0.09, Math.sin(a) * d], [-PI / 2 + (h1(i, 9) - 0.5) * 0.5, 0, a * 3], { y0: -2 }); } };

/** A sheet from a rule: at(u, v) → [x, y, z], u and v 0 … 1. */
export const surf = (D, fin, color, at, n, m, o = {}) => {
  const P = [], U = [], I = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) P.push(...at(i / n, j / m)), U.push(i / n, j / m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; I.push(a, b, b + 1, a, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setIndex(I), g.computeVertexNormals();
  return D.put(fin, color, g, null, null, { y0: -9, ...o });
};
export const cxz = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, b[2] - b[0], b[3] - b[1]];
/** The boxes a place draws as something else: found, left out of the plain drawing, handed back. */
export const take = (D, test) => { const got = D.def.boxes.filter((b) => test(b, MATS[b[6]])); const set = new Set(got); D.skip({ box: (b) => set.has(b) }); return got; };
export const rocks = (D, list, o = {}) => list.forEach((b, i) => D.rock(b, { step: D.phone ? 0.9 : 0.5, ...o, seed: i * 7 + 3 }));
/** A thin floor as its boards, laid across the way it runs. */
export const boards = (D, list, color = "#9b7a52") => list.forEach((b, k) => {
  const [x, z, w, d] = cxz(b), alongX = w > d, L = alongX ? w : d, n = Math.max(2, Math.round(L / 0.27)), s = L / n;
  for (let i = 0; i < n; i++) { const q = h1(i, k), t = -L / 2 + (i + 0.5) * s, c = new THREE.Color(color).multiplyScalar(0.82 + 0.34 * q), over = 0.05 + q * 0.09; D.box("wood", c, [x + (alongX ? t : 0), b[5] - 0.045, z + (alongX ? 0 : t)], alongX ? [s - 0.022, 0.085, d + over] : [w + over, 0.085, s - 0.022], { r: 0.014, seg: 1, rot: [alongX ? 0 : (q - 0.5) * 0.02, (q - 0.5) * 0.03, alongX ? (q - 0.5) * 0.02 : 0] }); }
  for (const e of [-1, 1]) { const o = (alongX ? d : w) * 0.36 * e; D.box("wood", "#6d5136", [x + (alongX ? 0 : o), b[4] + 0.02, z + (alongX ? o : 0)], alongX ? [w, 0.13, 0.12] : [0.12, 0.13, d], { r: 0.015, seg: 1 }); }
});
/** A low wall as upright boards under a rail (color), or as a basket's canes. */
export const fence = (D, list, { color = "#94734f", cane = false } = {}) => list.forEach((b, k) => {
  const [x, z, w, d] = cxz(b), ax = w > d, L = ax ? w : d, T = ax ? d : w, h = b[5] - b[4], c = new THREE.Color();
  if (cane) { const n = Math.max(3, Math.round(h / 0.13)); for (let i = 0; i < n; i++) D.box("cloth", c.set(i % 2 ? "#b98e52" : "#a67a42"), [x, b[4] + ((i + 0.5) * h) / n, z], ax ? [L + 0.03, h / n + 0.03, T + 0.02 + (i % 2) * 0.05] : [T + 0.02 + (i % 2) * 0.05, h / n + 0.03, L + 0.03], { r: 0.05, y0: b[4] }); D.box("wood", "#6b4526", [x, b[5], z], ax ? [L + 0.12, 0.11, T + 0.12] : [T + 0.12, 0.11, L + 0.12], { r: 0.05, seg: 3 }); return; }
  const n = Math.max(1, Math.round(L / 0.2));
  for (let i = 0; i < n; i++) { const t = -L / 2 + ((i + 0.5) * L) / n, q = h1(i, k); D.box("wood", c.set(color).multiplyScalar(0.8 + 0.36 * q), [x + (ax ? t : 0), b[4] + (h - 0.06) / 2 - q * 0.02, z + (ax ? 0 : t)], ax ? [L / n - 0.014, h - 0.06, T * 0.8] : [T * 0.8, h - 0.06, L / n - 0.014], { r: 0.012, y0: b[4] }); }
  D.box("wood", c.set(color).multiplyScalar(0.72), [x, b[5] - 0.02, z], ax ? [L, 0.09, T + 0.08] : [T + 0.08, 0.09, L], { r: 0.02, y0: b[4] });
});
/** A side of planking at z: strakes from y0 to y1, their ends staggered; holes: [x0, x1, y0, y1]. */
export const planking = (D, x0, x1, y0, y1, z, holes, color, row = 0.27) => {
  const n = Math.round((y1 - y0) / row), h = (y1 - y0) / n, c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const y = y0 + (i + 0.5) * h;
    let spans = [[x0, x1]];
    for (const [a, b, c0, c1] of holes) if (y + h / 2 > c0 && y - h / 2 < c1) spans = spans.flatMap(([p, q]) => [[p, Math.min(q, a)], [Math.max(p, b), q]].filter(([u, v]) => v - u > 0.05));
    for (const [p, q] of spans) for (let x = p; x < q - 0.05; ) { const e = Math.min(q, x + 2.2 + 2.6 * h1(i * 3 + Math.round(x), 4)), f = q - e < 0.6 ? q : e, k = h1(Math.round(x * 3), i); D.box("wood", c.set(color).multiplyScalar(0.78 + 0.4 * k), [(x + f) / 2, y, z], [f - x - 0.02, h - 0.018, 0.09 + 0.02 * k], { r: 0.014, y0: 0 }); x = f; }
  }
};
/** A rope hung between two points. */
export const rope = (D, a, b, sag = 0.3, r = 0.022, color = "#b79a66") => D.tube("cloth", color, [0, 0.25, 0.5, 0.75, 1].map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]), r, { sides: 5, n: 10 });
export const mast = (D, x, z, y0, y1, r) => D.turn("wood", "#7d5a3b", [x, 0, z], [[r * 1.15, y0], [r, y0 + 0.5], [r * 0.86, (y0 + y1) / 2], [r * 0.5, y1], [0, y1 + 0.1]], { seg: 16 });
/** A dish: its bowl, its ribs, the horn on three legs; faces +y, `r` across its half. */
const dish = (D, r, o, color = "#eef1f5") => {
  const k = 0.3 / r, y = (q) => q * q * k * 1.1; // (its curve)
  D.turn("gloss", color, [0, 0, 0], [...Array.from({ length: 9 }, (_, i) => [(r * i) / 8, y((r * i) / 8)]), [r, y(r) - 0.12], ...Array.from({ length: 8 }, (_, i) => [(r * (7 - i)) / 8, y((r * (7 - i)) / 8) - 0.12])].reverse(), { ...o, seg: 44 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; D.tube("metal", STEEL, [0.12, 0.5, 0.98].map((t) => [Math.cos(a) * r * t, y(r * t) - 0.2 - 0.25 * (1 - t), Math.sin(a) * r * t]), 0.045, { ...o, sides: 5, n: 6 }); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; D.tube("metal", "#7f868d", [[Math.cos(a) * r * 0.62, y(r * 0.62), Math.sin(a) * r * 0.62], [0, r * 0.72, 0]], 0.04, { ...o, sides: 6 }); }
  D.turn("metal", "#5f666d", [0, r * 0.62, 0], [[0.3, 0], [0.22, 0.2], [0.2, 0.55], [0, 0.6]], { ...o, seg: 14 }), D.turn("painted", DARK, [0, -0.7, 0], [[0.4, -0.2], [0.75, 0.1], [0.75, 0.45], [0.3, 0.6]], { ...o, seg: 20 });
};
/** A block letter from bars, `h` tall, on the face M looks out of (+z). */
const GLYPH = { S: [[0, 1, 1, 1], [0, 0.5, 0, 1], [0, 0.5, 1, 0.5], [1, 0, 1, 0.5], [0, 0, 1, 0]], E: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.8, 0.5], [0, 0, 1, 0]], N: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 1, 1, 0]], D: [[0, 0, 0, 1], [0, 1, 0.7, 1], [0.7, 1, 1, 0.7], [1, 0.7, 1, 0.3], [1, 0.3, 0.7, 0], [0.7, 0, 0, 0]], I: [[0.5, 0, 0.5, 1]], T: [[0, 1, 1, 1], [0.5, 0, 0.5, 1]] };
const glyph = (D, ch, color, M, h, fin = "gloss") => { for (const [x0, y0, x1, y1] of GLYPH[ch]) { const w = h * 0.72, a = [(x0 - 0.5) * w, (y0 - 0.5) * h], b = [(x1 - 0.5) * w, (y1 - 0.5) * h], L = Math.hypot(b[0] - a[0], b[1] - a[1]) + h * 0.17; D.put(fin, color, softBox(L, h * 0.17, h * 0.07, h * 0.025, 2).rotateZ(Math.atan2(b[1] - a[1], b[0] - a[0])).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0).applyMatrix4(M), null, null, { y0: -9 }); } };
/** A crown of leaves: sprays set over balls of the crown, lit as one round thing. */
export const crown = (D, balls, seed, n = 260) => {
  const P = [], N = [], U = [], C = [], I = [], a = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Color();
  balls.forEach(([x, y, z, r], k) => {
    for (let i = 0; i < (D.phone ? n * 0.45 : n) * (r / 4) ** 1.4; i++) {
      const u = h1(i, seed + k) * 2 - 1, q = h1(i, seed + k + 40) * TAU, s = Math.sqrt(1 - u * u), d = r * (0.72 + 0.36 * h1(i, seed + 80)), w = 1.05 + 0.8 * h1(i, seed + 9), v = P.length / 3;
      a.set(s * Math.cos(q), u, s * Math.sin(q)), t.set(h1(i, 3) - 0.5, h1(i, 4) - 0.5, h1(i, 5) - 0.5).cross(a).normalize(), b.crossVectors(a, t).addScaledVector(a, 0.5).normalize();
      const up = new THREE.Vector3(a.x * 0.8, a.y * 0.8 + 0.35, a.z * 0.8).normalize();
      c.set(["#4c7f2c", "#5f9634", "#3d6d28", "#76a63c"][i % 4]).multiplyScalar(0.62 + 0.42 * (u * 0.5 + 0.5));
      for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push(x + a.x * d + (t.x * e + b.x * f) * w * 0.5, y + a.y * d * 0.8 + (t.y * e + b.y * f) * w * 0.5, z + a.z * d + (t.z * e + b.z * f) * w * 0.5), N.push(up.x, up.y, up.z), U.push((e + 1) / 2, (f + 1) / 2), c.toArray(C, C.length);
      I.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)), g.setIndex(I);
  D.parts.push(["leaf", faced(g, { y0: -9 })]);
};
/** Bunting along a line. */
export const bunting = (D, a, b, n, colors) => { rope(D, a, b, 0.5, 0.015, "#e9e4d8"); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - 2 * t * (1 - t), z = a[2] + (b[2] - a[2]) * t, dx = (b[0] - a[0]) / n, dz = (b[2] - a[2]) / n; surf(D, "cloth", colors[i % colors.length], (u, v) => [x + dx * (u - 0.5) * 0.7 * (1 - v), y - v * 0.36, z + dz * (u - 0.5) * 0.7 * (1 - v) + 0.03 * Math.sin(v * 3 + i)], 2, 2); } };

export const DRESS = {
  rocketyard(D) {
    D.skip({ box: (b, m) => (m === "white" || m === "red" || (m === "steel" && b[5] > 3.9 && b[4] < 4.3 && b[0] < 20)) && b[4] < 4.3 && b[3] < 12, shape: (s) => s.kind !== "glow" });
    const hull = (x0, x1, z, body, stripe, hole, band) => {
      const L = x1 - x0, wx = [x0 + hole, x0 + hole + 2.4], tx = [x0 + L - hole - 3, x0 + L - hole], xs = span(x0, x1, 0.6, [...wx, ...tx]);
      const holes = [[wx[0], wx[1], (q, y) => q < z - 2 && y > 1.2 && y < 2.5], [tx[0] - 0.02, tx[1] + 0.02, (q, y) => q > z + 2 && y < 2.95]];
      D.hull("painted", xs, () => ringOf(2.52, 0.05, 4.62, 0.62, 0.5, z), { holes, inner: ["matte", "#4b5258"], color: (x) => { const t = (x - x0) / L; return (t > 0.7 && t < 0.78) || (t > 0.8 && t < 0.82) || t < 0.05 ? stripe : t > 0.3 && t < 0.42 ? band : body; } });
      for (const x of span(x0 + 0.3, x1 - 0.2, 2.1)) if (!(x > tx[0] - 0.15 && x < tx[1] + 0.15)) { const r = ringOf(2.57, 0.02, 4.66, 0.64, 0.52, z).map(([q, y]) => [x, y, q]); D.tube("metal", "#c3c9ce", r, 0.055, { closed: true, n: 46, sides: 6 }); }
      hatch(D, wx[0], wx[1], 1.2, 2.5, z - 2.54), D.tube("metal", "#59616a", [[tx[0], 0.3, z + 2.54], [tx[0] + 0.25, 1.1, z + 2.6], [tx[0] - 0.12, 1.9, z + 2.62], [tx[0] + 0.5, 2.98, z + 2.6], [tx[0] + 1.5, 2.8, z + 2.66], [tx[1] - 0.3, 3.05, z + 2.6], [tx[1] + 0.14, 2, z + 2.62], [tx[1] - 0.12, 1, z + 2.6], [tx[1], 0.3, z + 2.54]], 0.07, { n: 30 }); // the hole, torn
      D.turn("painted", stripe, [x1, 2.33, z], [[2.42, 0], [2.4, 0.5], [2.18, 1.7], [1.7, 3], [1.05, 4.1], [0.4, 4.85], [0.12, 5.05], [0.1, 5.9], [0, 5.95]], { rot: [0, 0, -PI / 2], seg: 40 });
      D.turn("metal", "#6d747b", [x0 + 0.1, 2.33, z], [[2.3, 0], [2.1, 0.35], [1.1, 0.6], [0.72, 0.9], [0.95, 1.5], [1.42, 2.15], [1.75, 2.7], [1.68, 2.72], [1.3, 2.1], [0.6, 1.2], [0, 1.15]], { rot: [0, 0, PI / 2], seg: 36 }); // its engine
      for (let k = 0; k < 4; k++) D.cut("painted", stripe, [x0 + 0.1, 2.33, z], [[1.9, 2.3], [-0.2, 2.3], [-1.3, 4.3, -0.5, 3.7], [-0.6, 4.35], [0.4, 3.9, 0.2, 4.3]], 0.2, { rot: [PI / 4 + (k * PI) / 2, 0, 0], bevel: 0.07 });
      D.sign([(wx[1] + tx[0]) / 2 + (hole > 6 ? 3 : 1), 2.1, z - 2.56], [5.2, 1.3], words("JUST SEND IT", { fg: stripe }), { rot: [0, PI, 0] });
      for (let k = 0; k < 5; k++) D.tube("rubber", ["#1b1d1f", "#a3332a", "#c99a2c"][k % 3], [[tx[0] + 0.5 + k * 0.4, 2.9, z + 2.5], [tx[0] + 0.45 + k * 0.42, 2.3 - 0.2 * h1(k), z + 2.68], [tx[0] + 0.6 + k * 0.36, 1.9 - 0.7 * h1(k, 3), z + 2.6]], 0.025, { sides: 5 });
    };
    hull(-28, -6, -16, "#e9ebe8", GREEN, 6, "#c9cdca"), hull(-10, 12, 8, "#a9b1b8", "#2f5f8c", 9, "#8d959c"), hull(6, 20, -12, "#c2402f", "#efece4", 4, "#9c3328");
    D.lattice("#c23b2c", [22, 12.2, 20], [22, 23.6, 20], 1.1, { bay: 1.3 }), D.lattice("#c23b2c", [22, 21, 20], [15.5, 21, 20], 0.7), D.tube("rubber", DARK, [[15.6, 20.7, 20], [15.2, 17.8, 20.2], [16.4, 14.6, 20.1], [19.6, 13, 20]], 0.09);
    scrap(D, 26, 6, 38, 3);
    for (const [x, z] of [[-14, 18], [-17, 20], [28, 4]]) D.turn("painted", "#d8dadb", [x, 0.95, z], [[0, -1.9], [0.6, -1.7], [0.9, -1.2], [0.95, 0], [0.9, 1.2], [0.6, 1.7], [0, 1.9]], { rot: [PI / 2, 0, h1(x) * 3] }); // spent tanks
  },
  bigsendy(D) {
    D.skip({ shape: () => true });
    D.late.push({ file: "Sendy.glb", fit: { y0: 4.7, y1: 17.2, x: 0, z: 0, half: 5.6, turn: Math.PI } });
    D.sign([0, 3.55, 6.2], [5.4, 1.1], words("SENDY", { bg: INK, edge: LIME }), { glow: 0.9 });
    for (const x of [-5.2, 5.2]) D.turn("painted", INK, [x, 0, 6.5], [[0.42, 0], [0.42, 0.1], [0.12, 0.25], [0.1, 3.2], [0.2, 3.3], [0, 3.3]]), D.ball("glow", "#e9ffb0", [x, 3.62, 6.5], 0.34);
  },
  gumball(D) {
    D.skip({ shape: (s) => !(s.kind === "sphere" && s.r > 1.2 && s.r < 2) });
    const pop = ["#ff3f8e", "#ffd23a", "#3fd0ff", "#7cff4f", "#ff8a1f", "#b46bff"];
    D.turn("glass", "#d9f1ff", [0, 11, 0], Array.from({ length: 25 }, (_, i) => { const a = -PI / 2 + 0.2 + (i / 24) * (PI - 0.44); return [Math.cos(a) * 5.6, Math.sin(a) * 5.6]; }), { seg: 56 });
    for (let i = 0; i < (D.phone ? 60 : 150); i++) { const a = i * 2.39996, y = 5.95 + (i / 150) * 6.6 + h1(i) * 0.3, R = Math.sqrt(Math.max(0, 5.2 ** 2 - (y - 11) ** 2)) - 0.75, d = Math.max(0, R) * Math.sqrt(h1(i, 2) * 0.55 + 0.45); D.ball("gloss", pop[i % 6], [Math.cos(a) * d, y + 0.3, Math.sin(a) * d], 0.62, { seg: 14 }); }
    D.turn("gloss", "#c8102e", [0, 5.25, 0], [[4.6, 0], [4.6, 0.35], [3.9, 0.55], [3.5, 1.0], [3.3, 1.0]]), D.turn("gold", GOLD, [0, 5.6, 0], [[4.62, 0], [4.7, 0.08], [4.62, 0.16]]);
    D.turn("gloss", "#c8102e", [0, 16.2, 0], [[1.9, 0], [2, 0.3], [1.7, 0.75], [1, 1.1], [0.5, 1.2], [0.5, 1.5], [0.32, 1.8], [0, 1.88]]), D.turn("gold", GOLD, [0, 16.15, 0], [[1.95, 0], [2.06, 0.08], [1.95, 0.18]]);
    // the slot and its crank over the door, the chute's flap
    D.turn("metal", "#d9dee2", [0, 4.35, 8.2], [[1.15, 0], [1.15, 0.12], [1, 0.2], [0, 0.2]], { rot: [PI / 2, 0, 0] }), D.box("metal", "#c2c8cd", [0, 4.35, 8.52], [1.7, 0.3, 0.22], { rot: [0, 0, 0.5], r: 0.1 }), D.ball("gloss", "#c8102e", [0.78, 4.78, 8.6], 0.22);
    D.sign([5.6, 3.4, 8.2], [3, 1.6], words("1 SEND", { bg: "#fff4d6", fg: "#c8102e", sub: "TURN FOR A TREAT" }));
  },
  dominoes(D) {
    D.skip({ shape: () => true });
    let i = 0;
    for (const b of D.def.boxes) {
      const w = b[2] - b[0], d = b[3] - b[1], h = b[5] - b[4], up = h > 6, flat = Math.abs(h - 1) < 0.01 && MATS[b[6]] === "black";
      if (!up && !flat) continue;
      D.skip({ box: (q) => q === b }), D.box("gloss", "#17191d", [(b[0] + b[2]) / 2, (b[4] + b[5]) / 2, (b[1] + b[3]) / 2], [w, h, d], { r: 0.14, seg: 4, y0: b[4] });
      const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2, ax = w > d, M = new THREE.Matrix4().makeRotationY(ax ? 0 : PI / 2).setPosition(cx, 0, cz), pips = [[1, 4], [6, 3], [2, 5], [5, 5], [3, 6], [4, 2]][i++ % 6];
      const dot = (x, y, s) => { const g = turned([[0.36, 0], [0.36, 0.05], [0.33, 0.05], [0.3, 0.02], [0, 0.012]], 18).rotateX(s * PI / 2); return g; };
      const at = { 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] };
      if (up) for (const s of [-1, 1]) {
        D.put("gold", GOLD, softBox(2.7, 0.09, 0.05, 0.02, 1).translate(0, 3.2, s * 0.51).applyMatrix4(M));
        pips.forEach((n, half) => at[n].forEach(([x, y]) => D.put("gloss", PEARL, dot(0, 0, s).translate(x * 0.85, (half ? 4.8 : 1.6) + y * 0.88, s * 0.49).applyMatrix4(M))));
      } else { D.put("gold", GOLD, softBox(0.09, 0.05, 2.7, 0.02, 1).translate(cx, 1.01, cz)), pips.forEach((n, half) => at[n].forEach(([x, y]) => D.put("gloss", PEARL, turned([[0.36, 0], [0.36, 0.05], [0.33, 0.05], [0.3, 0.02], [0, 0.012]], 18).translate(cx + (half ? 1.6 : -1.6) + y * 0.88, 0.99, cz + x * 0.85)))); }
    }
    D.sign([0, 2.95, -5.35], [6, 0.8], words("DOMINO RUN", { fg: GOLD }), { rot: [0, PI, 0] });
  },
  geode(D) {
    D.skip({ post: (p, m) => m === "crystal", shape: () => true });
    const gem = (x, z, y, r, h, lean, turn, color, fin = "crystal") => { const g = new THREE.CylinderGeometry(r * 0.82, r, h, 6, 1).toNonIndexed(), t = new THREE.ConeGeometry(r * 0.82, r * 1.5, 6, 1).translate(0, h / 2 + r * 0.75, 0).toNonIndexed(); for (const q of [g, t]) q.computeVertexNormals(), D.put(fin, color, q.translate(0, h / 2, 0), [x, y, z], [Math.cos(turn) * lean, turn, Math.sin(turn) * lean], { y0: -3 }); };
    const C = ["#b79cff", "#8f6df0", "#d9c8ff", "#a57bf5"];
    D.def.posts.filter((p) => MATS[p[5]] === "crystal").forEach(([x, z, r, , h], i) => {
      gem(x, z, -0.3, r * 1.04, h + 0.3, 0, i, C[i % 4]);
      for (let k = 0; k < 6; k++) { const a = k * 1.05 + i, d = r * (0.95 + 0.4 * h1(i, k)); gem(x + Math.cos(a) * d, z + Math.sin(a) * d, -0.25, r * (0.26 + 0.24 * h1(k, i)), h * (0.12 + 0.36 * h1(i * 7, k)), 0.34, -a + PI / 2, C[(i + k) % 4]); }
      D.rock([x - r * 1.5, z - r * 1.5, x + r * 1.5, z + r * 1.5, 0, 0.35], { color: "#6f6677", rough: 0.4, lean: 0.5 });
    });
    D.turn("rock", "#5d5668", [0, 0, 0], [[24.8, -0.2], [23.6, 0.35], [22.4, 0.28], [21.4, -0.1]], { seg: 90 });
    D.ball("crystal", "#c9a4ff", [0, 2.6, 0], 1.15, { seg: 7 }), D.ball("glow", "#d9b8ff", [0, 2.6, 0], 0.5);
    for (let k = 0; k < 7; k++) gem(Math.cos(k * 0.9) * 0.75, Math.sin(k * 0.9) * 0.75, 0.95, 0.2, 0.9 + h1(k), 0.4, -k * 0.9 + PI / 2, C[k % 4]);
    for (let k = 0; k < 40; k++) { const a = h1(k, 8) * TAU, d = 4 + h1(k, 9) * 13; gem(Math.cos(a) * d, Math.sin(a) * d, -0.05, 0.06 + 0.08 * h1(k, 3), 0.15 + 0.4 * h1(k, 4), 0.5, k, C[k % 4]); }
  },
  skybridge(D) {
    const y = 12;
    for (const z of [-1.6, 1.6]) { // a truss under the walk, cables over it
      D.tube("painted", "#c23b2c", [[-11.8, y - 1.7, z], [11.8, y - 1.7, z]], 0.11), D.tube("painted", "#c23b2c", [[-11.8, y - 0.32, z], [11.8, y - 0.32, z]], 0.09);
      for (let k = 0; k < 10; k++) { const x = -11.8 + k * 2.36; D.tube("painted", "#c23b2c", [[x, y - 1.7, z], [x + 1.18, y - 0.32, z]], 0.06), D.tube("painted", "#c23b2c", [[x + 1.18, y - 0.32, z], [x + 2.36, y - 1.7, z]], 0.06); }
      D.tube("metal", STEEL, Array.from({ length: 13 }, (_, k) => { const x = -13.5 + k * 2.25; return [x, y + 1.15 + 0.0245 * x * x, z]; }), 0.05, { n: 40 });
      for (let k = 1; k < 12; k++) { const x = -13.5 + k * 2.25; if (Math.abs(x) < 11.6) D.tube("metal", STEEL, [[x, y + 1.1, z], [x, y + 1.15 + 0.0245 * x * x, z]], 0.02, { sides: 5 }); }
      for (let k = 0; k < 9; k++) D.box("glow", "#e9ffb0", [-10.6 + k * 2.65, y + 0.03, z * 0.86], [0.5, 0.03, 0.05], { r: 0.01, seg: 1 });
    }
    for (let k = 0; k < 11; k++) D.box("painted", "#6d2a22", [-11.8 + k * 2.36, y - 1.68, 0], [0.12, 0.12, 3.2], { r: 0.02, seg: 1 });
    for (const x of [-16, 16]) for (const z of [-1.6, 1.6]) D.tube("painted", "#c23b2c", [[x + Math.sign(x) * -2.1, y, z], [x + Math.sign(x) * -2.1, y + 5.9, z]], 0.16);
    for (const x of [-13.9, 13.9]) D.tube("painted", "#c23b2c", [[x, y + 5.7, -1.7], [x, y + 5.7, 1.7]], 0.13);
  },
  fair(D) {
    D.skip({ shape: () => true, post: (p, m) => m === "gold", box: (b, m) => m === "paint" });
    const pop = ["#ff3f8e", "#ffd23a", "#3fd0ff", "#7cff4f"], R = 12.5;
    D.turning([0, 15, -24], "z", 0.12, (o) => {
      for (const z of [-1, 1]) {
        D.put("painted", PEARL, new THREE.TorusGeometry(R, 0.16, 8, 72).translate(0, 0, z), null, null, o), D.put("painted", PEARL, new THREE.TorusGeometry(R - 1.3, 0.09, 6, 60).translate(0, 0, z), null, null, o), D.put("painted", "#ff3f8e", new THREE.TorusGeometry(R * 0.36, 0.1, 6, 36).translate(0, 0, z), null, null, o);
        for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, b = ((k + 0.5) / 12) * TAU; D.tube("painted", PEARL, [[0, 0, z * 0.7], [Math.cos(a) * R, Math.sin(a) * R, z]], 0.06, o), D.tube("painted", PEARL, [[Math.cos(a) * (R - 1.3), Math.sin(a) * (R - 1.3), z], [Math.cos(b) * R, Math.sin(b) * R, z]], 0.045, { ...o, sides: 5 }), D.tube("painted", PEARL, [[Math.cos(b) * R, Math.sin(b) * R, z], [Math.cos(a + TAU / 12) * (R - 1.3), Math.sin(a + TAU / 12) * (R - 1.3), z]], 0.045, { ...o, sides: 5 }); }
        for (let k = 0; k < 60; k++) { const a = (k / 60) * TAU; D.ball("glow", k % 2 ? "#fff1c2" : pop[k % 4], [Math.cos(a) * R, Math.sin(a) * R, z * 1.19], 0.11, { ...o, seg: 8 }); }
      }
      D.turn("gold", GOLD, [0, 0, 0], [[0, -1.5], [0.7, -1.4], [0.85, -1.1], [0.85, 1.1], [0.7, 1.4], [0, 1.5]], { ...o, rot: [PI / 2, 0, 0] });
    });
    for (let k = 0; k < 12; k++) D.movers.push({ orbit: { at: [0, 15, -24], R, a: (k / 12) * TAU, speed: 0.12 }, parts: (() => { // a car, hung so it stays upright
      const o = { into: [] }, c = pop[k % 4];
      D.turn("gloss", c, [0, -1.95, 0], [[0, 0], [0.55, 0.02], [0.78, 0.22], [0.88, 0.85], [0.92, 0.9], [0.86, 0.95], [0.72, 0.3], [0, 0.24]], { ...o, seg: 26 }), D.turn("gold", GOLD, [0, -1.12, 0], [[0.88, 0], [0.95, 0.05], [0.88, 0.1]], { ...o, seg: 26 });
      D.turn("gloss", PEARL, [0, -0.1, 0], [[1.05, -0.12], [0.9, 0.12], [0.45, 0.36], [0, 0.44]], { ...o, seg: 26 }), D.turn("gloss", c, [0, -0.2, 0], [[1.06, 0], [1.1, 0.05], [1.06, 0.1]], { ...o, seg: 26 });
      for (let j = 0; j < 4; j++) { const a = (j / 4) * TAU + 0.4; D.tube("metal", STEEL, [[Math.cos(a) * 0.84, -1.05, Math.sin(a) * 0.84], [Math.cos(a) * 0.84, -0.15, Math.sin(a) * 0.84]], 0.03, { ...o, sides: 6 }); }
      return o.into;
    })() });
    for (const z of [-22.2, -25.8]) for (const s of [-1, 1]) D.tube("painted", "#ff3f8e", [[s * 7.5, 0, z + Math.sign(z + 24) * 0.7], [0, 15, z]], 0.3, { sides: 12 }), D.turn("matte", "#8f8c86", [s * 7.5, 0, z + Math.sign(z + 24) * 0.7], [[1.05, 0], [1.05, 0.35], [0.9, 0.45], [0, 0.45]]);
    for (const s of [-1, 1]) D.tube("painted", "#ff3f8e", [[s * 3.75, 7.5, -21.9], [s * 3.75, 7.5, -26.1]], 0.12);
    // the booths' awnings, counters and prizes
    for (let i = 0; i < 4; i++) {
      const x = -21 + i * 10, c = ["#d81f4a", "#137a35", "#2f5f8c", "#e08a1f"][i];
      for (let k = 0; k < 10; k++) { const g = new THREE.CylinderGeometry(1.35, 1.35, 0.56, 8, 1, true, -PI / 2, PI / 2.1).rotateZ(PI / 2); D.put("cloth", k % 2 ? PEARL : c, g.translate(x - 2.52 + k * 0.56, 1.72, 11.86), null, null, { y0: -3 }); }
      D.box("wood", "#c9a877", [x, 1.03, 11.75], [2.9, 0.07, 0.6], { r: 0.02 }), D.sign([x, 3.35, 11.83], [3.6, 0.62], words(["RING IT", "SEND TOSS", "ROCKET POP", "LUCKY DIP"][i], { bg: PEARL, fg: c }), { rot: [0, PI, 0] });
      for (let k = 0; k < 9; k++) D.ball("gloss", pop[(k + i) % 4], [x - 1.9 + k * 0.48, 1.86 + (k % 2) * 0.36, 15.6], 0.2, { seg: 14 });
      D.box("wood", "#a9834f", [x, 1.64, 15.6], [4.4, 0.05, 0.4], { r: 0.015, seg: 1 });
      for (let k = 0; k < 9; k++) D.ball("glow", "#fff1c2", [x - 2.4 + k * 0.6, 2.98, 11.72], 0.05, { seg: 6 });
    }
    // the bumper cars
    D.def.boxes.filter((b) => MATS[b[6]] === "paint").forEach((b, i) => {
      const x = (b[0] + b[2]) / 2, z = (b[1] + b[3]) / 2, c = pop[i % 4];
      D.cut("gloss", c, [x, 0.08, z], [[-0.92, 0], [-0.98, 0.5, -1, 0.2], [-0.7, 0.78, -0.95, 0.76], [-0.3, 0.72], [-0.1, 0.42], [0.3, 0.44], [0.8, 0.4, 0.62, 0.52], [0.95, 0]], 1.24, { bevel: 0.16 });
      D.put("rubber", "#1a1b1d", new THREE.CapsuleGeometry(0.17, 0.1, 4, 8).rotateZ(PI / 2).scale(0.1, 0.1, 0.1), [x, 0.2, z]); // (its seat's badge)
      D.tube("rubber", "#1a1b1d", ringOf(0.72, -1.02, 1.02, 0.34).map(([a, e]) => [x + e, 0.22, z + a]), 0.13, { closed: true, n: 40, sides: 8 }), D.box("rubber", "#2a2b2e", [x - 0.32, 0.5, z], [0.12, 0.4, 0.8], { r: 0.05 });
      D.tube("metal", STEEL, [[x - 0.8, 0.7, z], [x - 0.84, 3.05, z]], 0.025), D.tube("metal", "#33383c", [[x + 0.18, 0.5, z], [x + 0.02, 0.72, z]], 0.02), D.put("metal", "#33383c", new THREE.TorusGeometry(0.14, 0.02, 6, 18), [x, 0.74, z], [0, PI / 2, 0.5]);
    });
    for (const x of [14.2, 22, 29.8]) for (const z of [-7.7, 5.7]) D.tube("painted", "#2f5f8c", [[x, 0, z], [x, 3.3, z]], 0.09);
    for (const z of [-7.7, 5.7]) D.tube("painted", "#2f5f8c", [[14.2, 3.25, z], [29.8, 3.25, z]], 0.08);
    for (let k = 0; k < 9; k++) D.tube("painted", "#2f5f8c", [[14.2 + k * 1.95, 3.25, -7.7], [14.2 + k * 1.95, 3.25, 5.7]], 0.03, { sides: 5 });
    // the carousel: rockets to ride, under a striped top
    D.turning([-24, 0, -2], "y", 0.6, (o) => {
      for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, g = turned([[6.5, 3.8], [6.3, 4.2], [3.6, 5.4], [0.5, 6.7], [0, 6.75]], 4, { arc: TAU / 16, from: a }); D.put("cloth", k % 2 ? PEARL : "#ff3f8e", g, null, null, o); D.put("gloss", k % 2 ? "#ffd23a" : "#ff3f8e", turned([[6.52, 3.35], [6.56, 3.82]], 4, { arc: TAU / 16, from: a }), null, null, o); D.ball("glow", "#fff1c2", [Math.cos(a) * 6.6, 3.84, Math.sin(a) * 6.6], 0.1, { ...o, seg: 8 }); }
      D.turn("gold", GOLD, [0, 0, 0], [[1.5, 0.35], [1.5, 0.6], [0.8, 0.8], [0.7, 3.4], [1.2, 3.8], [0, 3.9]], o), D.turn("gold", GOLD, [0, 6.7, 0], [[0.5, 0], [0.3, 0.3], [0.35, 0.5], [0, 1.1]], o);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU, x = Math.cos(a) * 4.2, z = Math.sin(a) * 4.2, y = 1.25 + 0.25 * Math.sin(k * 2.1), c = pop[k % 4];
        D.turn("gold", GOLD, [x, 0.35, z], [[0.05, 0], [0.05, 3.5]], { ...o, seg: 10 });
        D.turn("gloss", c, [x, y, z], [[0.12, -0.9], [0.3, -0.75], [0.42, -0.2], [0.4, 0.3], [0.24, 0.8], [0, 1.12]], { ...o, rot: [PI / 2, 0, 0], seg: 20 });
        for (let f = 0; f < 3; f++) D.cut("gloss", PEARL, [x, y, z], [[-0.85, 0.24], [-0.35, 0.36], [-0.75, 0.72], [-1.02, 0.7]], 0.06, { ...o, rot: [0, -PI / 2, 0], bevel: 0.02 });
      }
    });
    for (let s = 0; s < 4; s++) { const pts = [[-24, 6.9, -2], [-10, 4.2, 3], [6, 5.2, 8], [22, 3.6, 6]].map(([x, y, z]) => [x + s * 3, y, z + s * 2 - 3]); D.tube("matte", "#2a2b2e", pts, 0.015, { sides: 4, n: 40 }); const c = new THREE.CatmullRomCurve3(pts.map(v3)); for (let k = 1; k < 24; k++) { const p = c.getPoint(k / 24); D.ball("glow", pop[k % 4], [p.x, p.y - 0.09, p.z], 0.07, { seg: 7 }); } }
  },
  windfarm(D) {
    D.skip({ shape: () => true, post: (p, m) => m === "white" });
    for (const [x, z, s] of [[-22, -14, 0.1], [4, -26, 0.13], [24, 8, 0.09]]) {
      D.turn("gloss", "#eef1f2", [x, 0, z], [[1.72, 0], [1.72, 0.25], [1.42, 0.3], [1.38, 3], [1.18, 12], [0.98, 22], [0.84, 30.2]], { seg: 40 });
      for (const y of [10, 20]) D.turn("metal", STEEL, [x, y, z], [[1.27 - y * 0.0135, 0], [1.3 - y * 0.0135, 0.04], [1.3 - y * 0.0135, 0.12], [1.27 - y * 0.0135, 0.16]], { seg: 40 });
      D.turn("gloss", "#eef1f2", [x, 30.9, z + 0.6], [[0, -3], [0.7, -2.9], [1.12, -2.2], [1.24, -0.6], [1.22, 1.6], [0.98, 2.4], [0.9, 2.5], [0, 2.5]], { rot: [PI / 2, 0, 0], seg: 28 }), D.ball("glow", "#ff4b3a", [x, 32.3, z - 1.2], 0.13);
      D.turning([x, 30.9, z + 3.6], "z", s * 9, (o) => {
        D.turn("gloss", "#eef1f2", [0, 0, 0], [[0.95, -0.7], [0.95, 0.2], [0.72, 0.85], [0.34, 1.2], [0, 1.28]], { ...o, rot: [PI / 2, 0, 0], seg: 26 });
        for (let k = 0; k < 3; k++) { // a blade: broad and turned at its root, fine at its tip
          const P = [], I = [], n = 18, m = 10;
          for (let i = 0; i <= n; i++) { const t = i / n, r = 0.6 + t * 13.2, w = t < 0.12 ? 0.42 + t * 5 : 1.06 * (1 - (t - 0.12) * 0.86), th = 0.34 * (1 - t) ** 1.4 + 0.03, tw = 0.5 * (1 - t) ** 2; for (let j = 0; j < m; j++) { const a = (j / m) * TAU, u = (Math.cos(a) * 0.5 + (t > 0.12 ? 0.16 : 0)) * w, v = Math.sin(a) * 0.5 * th * (1 - 0.4 * Math.cos(a)); P.push(u * Math.cos(tw) - v * Math.sin(tw), r, u * Math.sin(tw) + v * Math.cos(tw)); } }
          for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + ((j + 1) % m); I.push(a, a + m, b, b, a + m, b + m); }
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2)), g.setIndex(I), g.computeVertexNormals();
          D.put("gloss", "#f4f6f6", g, null, [0, 0, (k / 3) * TAU], o);
        }
      });
    }
    for (const p of D.def.posts) if (MATS[p[5]] === "wood" && p[4] < 3) { D.skip({ post: (q) => q === p }); for (let k = 0; k < 3; k++) D.turn("cloth", ["#d2b45c", "#c6a64e", "#d9bd6a"][k], [p[0], p[4] / 2, p[1]], [[0, -p[4] / 2], [1.14, -p[4] / 2], [1.2, -p[4] / 2 + 0.1], [1.2, p[4] / 2 - 0.1], [1.1, p[4] / 2], [0.7, p[4] / 2 + 0.02], [0, p[4] / 2 - 0.02]], { seg: 26 }); }
  },
  shipwreck(D) {
    const y = 4.6, W = "#6e4c31";
    D.skip({ shape: () => true, post: (p, m) => m === "darkwood" });
    planking(D, -16.25, 16.25, 0.05, 4.6, -5.26, [[4, 7, 0, 2.6]], "#9a7049"), planking(D, -16.25, 16.25, 0.05, 4.6, 5.26, [[-10, -6, 0, 3]], "#9a7049");
    for (const s of [-1, 1]) for (const [q, r, c] of [[0.2, 0.09, W], [0.36, 0.09, W], [0.54, 0.11, "#c79a4a"], [0.72, 0.09, W], [0.92, 0.15, "#c79a4a"]]) D.tube("wood", c, Array.from({ length: 11 }, (_, i) => { const t = (i / 10) * 0.985, w = 5.34 * Math.sqrt(1 - t ** 1.9), top = 5.8 + t * 1.5, foot = 0.02 + 2.4 * t ** 2.2, u = Math.sign(q - 0.5) * Math.abs((q - 0.5) * 2) ** (1 / 0.7); return [16.2 + t * 7.4, foot + (top - foot) * q, s * w * Math.max(0.0001, 1 - u * u) ** 0.25]; }), r, { sides: 8, n: 30 });
    const runs = (z, h) => (h > 3.05 ? [[-16.3, 16.3]] : z < 0 ? [[-16.3, 3.9], [7.1, 16.3]] : [[-16.3, -10.1], [-5.9, 16.3]]);
    for (const s of [-1, 1]) {
      for (const [h, r, c] of [[0.5, 0.1, W], [1.5, 0.1, W], [2.5, 0.12, "#c79a4a"], [3.6, 0.1, W], [4.62, 0.16, "#c79a4a"], [5.72, 0.12, W]]) for (const [a, b] of runs(s, h)) D.tube("wood", c, [[a, h, s * 5.27], [b, h, s * 5.27]], r, { sides: 8 });
      for (let k = 0; k < 14; k++) { const x = -15.4 + k * 2.35; if (!runs(s, 1).some(([a, b]) => x > a + 0.2 && x < b - 0.2)) continue; D.box("wood", W, [x, 2.4, s * 5.27], [0.2, 4.6, 0.16], { r: 0.03, seg: 1 }), D.box("wood", "#5d422b", [x, 2.3, s * 4.66], [0.26, 4.6, 0.24], { r: 0.04, seg: 1 }); }
      for (let k = 0; k < 5; k++) { const x = -13 + k * 2.35 * 2 - (s < 0 ? 0 : 1); if (x > -11 && x < -5 && s > 0) continue; if (x > 3 && x < 8 && s < 0) continue; D.box("painted", "#a3332a", [x, 3.05, s * 5.33], [0.95, 0.85, 0.09], { r: 0.03 }), D.turn("metal", "#33373a", [x, 2.98, s * 5.1], [[0.2, 0], [0.17, 0.7], [0.2, 0.74], [0.2, 0.86], [0.1, 0.86], [0.1, 0.5]], { rot: [s * PI / 2, 0, 0], seg: 16 }); } // her guns
    }
    // the bow, its planks drawing in to the stem; the bowsprit; the stern's windows
    D.hull("wood", span(16.2, 23.6, 0.5), (x) => { const t = (x - 16.2) / 7.4, w = 5.3 * Math.sqrt(Math.max(0.0004, 1 - t ** 1.9)), top = 5.8 + t * 1.5, foot = 0.02 + 2.4 * t ** 2.2; return Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * TAU - PI / 2, c = Math.cos(a), q = Math.sin(a); return [w * Math.sign(c) * Math.abs(c) ** 0.5, foot + (top - foot) * (0.5 + 0.5 * Math.sign(q) * Math.abs(q) ** 0.7)]; }); }, { color: (x, h) => (Math.abs(((h * 2.6) % 1) - 0.5) > 0.42 ? "#4a3220" : ["#8a6342", "#966d4a", "#7d583a"][Math.floor(h * 2.6) % 3]) });
    D.tube("wood", W, [[22.4, 0.3, 0], [23.6, 3, 0], [23.9, 7.4, 0]], 0.24, { sides: 10 }), D.tube("wood", "#7d5a3b", [[19, 5.8, 0], [30, 10.4, 0]], 0.22, { sides: 10 });
    D.ball("gold", GOLD, [24.5, 6.2, 0], [0.42, 0.72, 0.42]), D.turn("gold", GOLD, [24.4, 5.2, 0], [[0.1, -0.6], [0.34, 0], [0.2, 0.5], [0, 0.6]]);
    D.box("wood", "#c79a4a", [-16.36, 4.5, 0], [0.2, 0.3, 10.8], { r: 0.06 }), D.box("wood", "#c79a4a", [-16.36, 2, 0], [0.2, 0.24, 10.8], { r: 0.06 });
    for (const z of [-3.6, -1.2, 1.2, 3.6]) D.box("pane", "#2b2412", [-16.3, 3.25, z], [0.08, 1.5, 1.5], { r: 0.02 }), D.box("glow", "#a8752c", [-16.31, 3.25, z], [0.05, 1.1, 1.1], { r: 0.01, seg: 1 }), [-0.75, 0, 0.75].forEach((o) => D.box("gold", GOLD, [-16.37, 3.25, z + o], [0.08, 1.6, 0.07], { r: 0.02, seg: 1 }));
    lamp(D, -16.9, 6.6, 0, "#ffc46a"), D.tube("metal", DARK, [[-16.3, 5.6, 0], [-16.9, 6.7, 0]], 0.04);
    for (const [x, k] of [[-8, 0], [3, 1]]) {
      mast(D, x, 0, y, y + 16, 0.36), D.turn("wood", W, [x, y, 0], [[0.62, 0], [0.62, 0.3], [0.36, 0.42]], { seg: 16 });
      for (const [h, L] of [[y + 13.2, 3.6], [y + 6.6 + k * 0.2, 4.7]]) D.tube("wood", "#7d5a3b", [[x + 0.42, h, -L], [x + 0.42, h + 0.05, 0], [x + 0.42, h, L]], 0.13, { sides: 8 });
      const torn = (u, v) => (v > 0.82 ? (h1(Math.round(u * 14), k) - 0.35) * 1.1 : 0);
      surf(D, "cloth", "#e8dcc0", (u, v) => [x + 0.5 + Math.sin(v * PI) * (0.9 + 0.7 * Math.sin(u * PI)), y + 13.1 - v * 6.3 + torn(u, v), (u - 0.5) * (7 + v * 2)], 28, 14);
      for (let q = 1; q < 6; q++) surf(D, "cloth", "#cbbd9c", (u, v) => { const w = q / 6 + (v - 0.5) * 0.008; return [x + 0.515 + Math.sin(u * PI) * (0.9 + 0.7 * Math.sin(w * PI)), y + 13.1 - u * 5.4, (w - 0.5) * (7 + u * 2)]; }, 14, 1); // (its seams)
      for (const s of [-1, 1]) for (let q = 0; q < 4; q++) { rope(D, [x - 1.2 + q * 0.8, y + 1.2, s * 5.1], [x, y + 12.4, s * 0.2], 0.05, 0.025, "#3a2f22"); if (!q) for (let t = 1; t < 15; t++) { const f = t / 16; rope(D, [x - 1.2 * (1 - f), y + 1.2 + 11.2 * f, s * (5.1 - 4.9 * f)], [x + 1.2 * (1 - f), y + 1.2 + 11.2 * f, s * (5.1 - 4.9 * f)], 0.02, 0.014, "#3a2f22"); } }
      surf(D, "cloth", k ? LIME : "#1d2320", (u, v) => [x - 0.1 - u * 2.2, y + 16 - v * 1.2 + 0.18 * Math.sin(u * 6), 0.16 * Math.sin(u * 7 + v)], 12, 4);
    }
    rope(D, [-8, y + 15, 0], [3, y + 15.4, 0], 0.6), rope(D, [3, y + 15.4, 0], [29.6, 10.2, 0], 0.4), rope(D, [-8, y + 15, 0], [-16, y + 1.2, 0], 0.3);
    D.put("wood", "#7d5a3b", new THREE.TorusGeometry(0.72, 0.06, 8, 24).rotateY(PI / 2), [13.3, y + 1.35, 0]), Array.from({ length: 8 }, (_, i) => D.tube("wood", "#7d5a3b", [[13.3, y + 1.35, 0], [13.3, y + 1.35 + Math.sin(i * PI / 4) * 0.95, Math.cos(i * PI / 4) * 0.95]], 0.03, { sides: 6 }));
    barrels(D, [[-20, 6], [-19, 7.1], [-4, 3.9], [-3.1, 4.1], [13.4, -3.4], [-24, 6.2]]), scrap(D, 18, 9, 26, 21, ["#7d5a3b", "#6d5136", "#4a321f"]);
    for (let k = 0; k < 12; k++) D.tube("wood", W, [[-14 + k * 2.6 + h1(k), 0.08, (k % 2 ? 1 : -1) * (7 + h1(k, 2) * 6)], [-12.4 + k * 2.6 + h1(k, 4) * 2, 0.16, (k % 2 ? 1 : -1) * (6.6 + h1(k, 3) * 7)]], 0.1, { sides: 6 });
  },
  chess(D) {
    D.skip({ shape: () => true, post: () => true });
    for (const [x, z, r, y0, top, mi] of D.def.posts) {
      const dark = MATS[mi] === "black", c = dark ? "#1b1e24" : PEARL, trim = GOLD, H = top - y0, k = { 3.2: "pawn", 5: "rook", 5.4: "knight", 6.4: "bishop", 7.6: "queen" }[+(top - (y0 > 1 ? y0 : 0)).toFixed(1)] ?? (top > 8 ? "king" : "pawn");
      const foot = [[r * 1.5, 0], [r * 1.52, 0.18], [r * 1.42, 0.34], [r * 1.44, 0.46], [r * 1.36, 0.62], [r * 1.12, 0.78], [r * 1.02, 0.95]], neck = [[r * 0.84, H * 0.5], [r * 0.8, H * 0.76]], collar = [[r * 1.16, H * 0.9], [r * 1.2, H * 0.92], [r * 1.05, H * 0.955]];
      const T = (p, o = {}) => D.turn("gloss", c, [x, y0, z], p, { seg: 44, y0, ...o }), ring = (h, q) => D.turn("gold", trim, [x, y0 + h, z], [[q - 0.04, -0.05], [q + 0.05, 0], [q - 0.04, 0.05]], { seg: 44 });
      ring(0.4, r * 1.45);
      if (k === "pawn") T([...foot, ...neck, ...collar, [r * 0.55, H * 0.98], ...Array.from({ length: 12 }, (_, i) => { const a = -1.1 + (i / 11) * (1.1 + PI / 2); return [Math.cos(a) * 1.02, H + 0.72 + Math.sin(a) * 1.02]; })]), ring(H * 0.91, r * 1.2);
      else if (k === "rook") {
        T([...foot, ...neck, [r * 1.05, H * 0.86], [r * 1.34, H * 0.92], [r * 1.36, H + 0.35], [r * 1.02, H + 0.35], [r * 1.0, H + 0.1], [0, H + 0.1]]), ring(H * 0.9, r * 1.26);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; D.put("gloss", c, turned([[r * 1.36, 0], [r * 1.36, 0.62], [r * 1.02, 0.62], [r * 1.02, 0]], 6, { arc: 0.64, from: a }), [x, top + 0.34, z]); for (const e of [0, 0.64]) D.box("gloss", c, [x + Math.cos(a + e) * r * 1.19, top + 0.65, z + Math.sin(a + e) * r * 1.19], [r * 0.34, 0.62, 0.05], { r: 0.015, rot: [0, -a - e, 0] }); }
      } else if (k === "knight") {
        T([...foot, ...neck.slice(0, 1), [r * 1.02, H * 0.56], [0, H * 0.58]]), ring(H * 0.54, r * 0.96);
        const f = dark ? 1 : -1, q = D.shape([[-1.1, H * 0.55], [-1.32, H * 0.86, -1.4, H * 0.7], [-0.72, H * 1.3, -1.25, H * 1.14], [-0.42, H * 1.5, -0.66, H * 1.42], [-0.2, H * 1.36], [0.42, H * 1.27, 0.12, H * 1.36], [1.36, H * 0.99, 0.98, H * 1.16], [1.42, H * 0.88, 1.52, H * 0.94], [1.0, H * 0.83, 1.24, H * 0.82], [0.36, H * 0.93, 0.72, H * 0.93], [0.66, H * 0.72, 0.34, H * 0.84], [1.04, H * 0.55, 1.02, H * 0.64]]);
        D.cut("gloss", c, [x, y0, z], q, 1.3, { bevel: 0.24, rot: [0, f > 0 ? -PI / 2 : PI / 2, 0], curve: 14 });
        for (let i = 0; i < 7; i++) D.ball("gold", trim, [x, y0 + H * (0.68 + i * 0.105), z - f * (1.27 - i * i * 0.013 - (i > 3 ? (i - 3) * 0.14 : 0))], [0.2, 0.25, 0.14], { seg: 10 });
        for (const e of [-1, 1]) D.ball("gold", trim, [x + e * 0.62, y0 + H * 1.13, z + f * 0.42], 0.12, { seg: 10 });
      } else {
        const tall = k === "king" ? 1.15 : 1;
        T([...foot, ...neck, ...collar, [r * 0.72, H * 0.975], ...(k === "bishop" ? [[r * 0.82, H + 0.15], [r * 0.92, H + 0.75], [r * 0.72, H + 1.35], [r * 0.3, H + 1.95], [0.2, H + 2.02], [0.26, H + 2.2], [0.16, H + 2.4], [0, H + 2.44]] : [[r * 0.8, H + 0.2], [r * 1.1, H + 0.95 * tall], [r * 1.12, H + 1.05 * tall], [r * 0.98, H + 1.08 * tall], [r * 0.6, H + 1.26 * tall], [0.2, H + 1.36 * tall], ...(k === "queen" ? [[0.3, H + 1.5], [0.28, H + 1.72], [0, H + 1.86]] : [[0, H + 1.6]])])]), ring(H * 0.92, r * 1.2), ring(H * 0.86, r * 1.0);
        if (k === "bishop") D.box("gold", trim, [x + 0.34, top + 1.2, z], [0.12, 1.0, r * 1.5], { rot: [0, 0, -0.6], r: 0.03 });
        if (k === "queen") for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; D.ball("gold", trim, [x + Math.cos(a) * r * 1.08, top + 1.14, z + Math.sin(a) * r * 1.08], 0.17, { seg: 10 }); }
        if (k === "king") D.box("gold", trim, [x, top + 2.55, z], [0.34, 1.7, 0.34], { r: 0.08 }), D.box("gold", trim, [x, top + 2.75, z], [1.25, 0.34, 0.34], { r: 0.08 });
      }
    }
    for (const s of [-1, 1]) D.box("gold", GOLD, [0, 0.045, s * 16.12], [32.5, 0.1, 0.24], { r: 0.03 }), D.box("gold", GOLD, [s * 16.12, 0.045, 0], [0.24, 0.1, 32], { r: 0.03 });
  },
  crater(D) {
    D.skip({ shape: () => true });
    rocks(D, take(D, (b, m) => (m === "dirt" || m === "stone") && Math.min(b[2] - b[0], b[3] - b[1]) > 1.55 && b[5] > 1), { color: "#94836f", rough: 0.55, lean: 0.55 });
    const g = new THREE.IcosahedronGeometry(3, D.phone ? 4 : 7), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const [x, y, z] = [P.getX(i), P.getY(i), P.getZ(i)], f = 0.78 + 0.5 * fbm(x * 0.5 + 9, y * 0.5, z * 0.5, 5, 4); P.setXYZ(i, x * f, y * f * 0.95, z * f); }
    g.computeVertexNormals(), D.lava(faced(g.translate(0, 2.1, 0)));
    D.turn("rock", "#544840", [0, 0, 0], [[13.6, -0.3], [12, 0.24], [9.6, 0.1], [7, 0.16], [4.4, 0.12], [3.1, 0.3], [2.4, 0.9]], { seg: 72 });
    for (let k = 0; k < 9; k++) { const a = k * 0.7 + 0.2; D.lava(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 1, 2, 3, 4].map((t) => new THREE.Vector3(Math.cos(a + 0.12 * Math.sin(t * 2 + k)) * (2.6 + t * 1.6), 0.09, Math.sin(a + 0.12 * Math.sin(t * 2 + k)) * (2.6 + t * 1.6)))), 12, 0.09 - 0.004 * k, 5)); }
    D.stones(90, 5, 27, ["#6d6055", "#4a3f38"], { small: 0.1, big: 0.6 });
  },
  pyramid(D) {
    D.skip({ shape: () => true });
    const L = 3.6, o = [14, 14 - L, 14 - 2 * L, 14 - 3 * L].map((v, i) => (i ? D.def.boxes.filter((b) => b[4] === 2.4 * i && b[5] === +(2.4 * (i + 1)).toFixed(1) && b[0] === -b[2] && b[0] === b[1])[0]?.[2] ?? v : v));
    o.forEach((a, t) => { // each tier faced in courses of block
      if (a < 1) return;
      const gold = t === 3, y0 = t * 2.4, n = 3, h = 2.4 / n;
      for (let c = 0; c < n; c++) for (let s = 0; s < 4; s++) {
        const m = Math.max(3, Math.round((a * 2) / 1.7)), w = (a * 2) / m, off = c % 2 ? w / 2 : 0;
        for (let k = 0; k < m + (c % 2 ? 1 : 0); k++) {
          let x0 = Math.max(-a - 0.1, -a + k * w - off), x1 = Math.min(a + 0.1, -a + (k + 1) * w - off);
          if (!t && c < n && x1 > -2.05 && x0 < 2.05) { if (x0 < -2.3) x1 = -2.05; else if (x1 > 2.3) x0 = 2.05; else continue; } // (its doors)
          if (x1 - x0 < 0.12) continue;
          const q = h1(k * 7 + c, s + t * 5), mid = (x0 + x1) / 2, out = a + 0.03 + q * 0.05;
          D.box(gold ? "gold" : "stone", gold ? GOLD : new THREE.Color("#cfae78").multiplyScalar(0.86 + 0.24 * q), [[mid, y0 + (c + 0.5) * h, out], [out, y0 + (c + 0.5) * h, -mid], [-mid, y0 + (c + 0.5) * h, -out], [-out, y0 + (c + 0.5) * h, mid]][s], [x1 - x0 - 0.035, h - 0.035, 0.24], { rot: [0, (s * PI) / 2, 0], r: 0.045, seg: 1 });
        }
      }
    });
    D.turn("gold", GOLD, [0, 9.6, 0], [[3.0, 0], [2.95, 0.3], [0, 3.4]], { seg: 4, rot: [0, PI / 4, 0] }), D.ball("glow", "#fff1b0", [0, 13.2, 0], 0.28);
    const glyphs = (g, w, h) => { g.strokeStyle = "#7a5a2c", g.lineWidth = h * 0.045, g.lineCap = "round", g.lineJoin = "round"; const n = Math.round(w / h / 0.62); for (let i = 0; i < n; i++) { const x = ((i + 0.5) * w) / n, y = h / 2, r = h * 0.24, P = (l) => { g.beginPath(), l.forEach(([a, b], k) => (k ? g.lineTo(x + a * r, y + b * r) : g.moveTo(x + a * r, y + b * r))), g.stroke(); }; [() => { P([[0, -1.3], [0.55, -0.3], [0.5, 0.8], [-0.5, 0.8], [-0.55, -0.3], [0, -1.3]]), P([[-0.5, 0.4], [-1, 1.2]]), P([[0.5, 0.4], [1, 1.2]]); }, () => { g.beginPath(), g.ellipse(x, y, r, r * 0.55, 0, 0, 7), g.stroke(), g.beginPath(), g.arc(x, y, r * 0.25, 0, 7), g.stroke(); }, () => P([[-1, 0.4], [-0.5, -0.4], [0, 0.4], [0.5, -0.4], [1, 0.4]]), () => { P([[-0.8, 1], [0, -1], [0.8, 1], [-0.8, 1]]); }, () => { for (let a = 0; a < 6; a++) P([[Math.cos(a) * 0.4, Math.sin(a) * 0.4], [Math.cos(a) * 1.1, Math.sin(a) * 1.1]]); }][(i * 3) % 5](); } };
    for (let s = 0; s < 4; s++) for (const e of [-1, 1]) { const a = (s * PI) / 2, x = e * 8, z = 14.24; D.sign([x * Math.cos(a) + z * Math.sin(a), 1.2, -x * Math.sin(a) + z * Math.cos(a)], [10.6, 0.72], glyphs, { rot: [0, a, 0] }); }
    for (const [x, z] of [[-5.9, -7], [5.9, 7], [-7, 5.9], [7, -5.9]]) D.turn("metal", "#6b5630", [x, 1.55, z], [[0.05, -0.3], [0.16, 0], [0.18, 0.05], [0, 0.05]], { seg: 12 }), D.ball("glow", "#ff9a3a", [x, 1.72, z], [0.09, 0.2, 0.09], { seg: 8 });
  },
  satellite(D) {
    D.skip({ shape: (s) => s.kind !== "glow" });
    rocks(D, take(D, (b, m) => m === "dirt"), { color: "#7d6a54", rough: 0.4, lean: 0.4 });
    for (const [x, w, d] of [[-12.25, 15.5, 4], [11.75, 14.5, 5]]) {
      const n = Math.round(w / 2.4);
      D.sign([x, 0.465, 0], [w - 0.2, d - 0.2], (g, W, H) => { g.fillStyle = "#0b1730", g.fillRect(0, 0, W, H); const c = W / (n * 6), r = Math.round(H / c); for (let i = 0; i < n * 6; i++) for (let j = 0; j < r; j++) { const l = 22 + h1(i, j) * 12; (g.fillStyle = `hsl(${216 + h1(j, i) * 14} 62% ${h1(i * 3, j) > 0.95 ? 9 : l}%)`), g.fillRect(i * c + c * 0.06, (j * H) / r + c * 0.06, c * 0.88, H / r - c * 0.12); } g.strokeStyle = "#c9cfd6", g.lineWidth = c * 0.16; for (let i = 0; i <= n; i++) g.strokeRect(((i * W) / n) | 0, 0, 1, H); }, { rot: [-PI / 2, 0, 0], px: 1024 });
      for (const s of [-1, 1]) D.box("metal", "#c9cfd6", [x, 0.3, s * (d / 2 + 0.03)], [w, 0.34, 0.1], { r: 0.03 });
    }
    for (const [z, s] of [[-3.17, -1], [3.17, 1]]) for (let k = 0; k < 9; k++) { const x = -3.7 + k * 0.92; if (z > 0 && x > -1.9 && x < 1.4) continue; surf(D, "foil", k % 2 ? "#d9a441" : "#e6b95a", (u, v) => [x - 0.45 + u * 0.9, 0.2 + v * 4.2, z + s * 0.05 * (0.4 + Math.sin(u * 9 + k * 2 + v * 4) * Math.sin(v * 13 + k))], 7, 14); } // its foil
    { const into = [];
      dish(D, 4, { into });
      const M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.75, 0.4, 0)).setPosition(0, 7.6, 0); for (const [f, g] of into) D.parts.push([f, g.applyMatrix4(M)]); }
    D.tube("metal", STEEL, [[0, 6, 0], [0, 7.6, 0]], 0.28, { sides: 12 });
    for (const [x, z] of [[-3.4, -2.4], [3.4, -2.4]]) D.turn("metal", "#5f666d", [x, 5, z], [[0.18, 0], [0.2, 0.3], [0.42, 0.85], [0.38, 0.85], [0.12, 0.3]], { seg: 18 });
    D.tube("metal", STEEL, [[3.6, 4.8, 2.4], [6.4, 7.4, 3.6]], 0.05), D.tube("metal", STEEL, [[-3.6, 4.8, 2.4], [-5.9, 8.2, 4.2]], 0.05), D.ball("glow", "#ff5a4a", [-5.9, 8.25, 4.2], 0.13), scrap(D, 28, 5, 22, 5, ["#d9a441", STEEL, "#20304e"]);
  },
  drivein(D) {
    D.skip({ shape: () => true });
    D.sign([0, 9, -28.96], [29, 11.6], (g, w, h) => { // the feature: a rocket over a ringed planet
      const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, "#071425"), s.addColorStop(0.6, "#12406a"), s.addColorStop(1, "#f0a04a"), (g.fillStyle = s), g.fillRect(0, 0, w, h);
      for (let i = 0; i < 160; i++) (g.fillStyle = `rgba(255,255,255,${0.3 + h1(i, 3) * 0.7})`), g.fillRect(h1(i) * w, h1(i, 1) * h * 0.7, 2 + h1(i, 2) * 2, 2 + h1(i, 2) * 2);
      const p = g.createRadialGradient(w * 0.7, h * 0.34, h * 0.05, w * 0.74, h * 0.42, h * 0.3); p.addColorStop(0, "#ffe9b0"), p.addColorStop(1, "#b4562a"), (g.fillStyle = p), g.beginPath(), g.arc(w * 0.74, h * 0.4, h * 0.24, 0, 7), g.fill();
      (g.strokeStyle = "#ffe2a8"), (g.lineWidth = h * 0.022), g.beginPath(), g.ellipse(w * 0.74, h * 0.4, h * 0.44, h * 0.09, -0.3, 0, 7), g.stroke();
      g.save(), g.translate(w * 0.34, h * 0.42), g.rotate(0.7), (g.fillStyle = "#ffb52e"), g.beginPath(), g.moveTo(-h * 0.06, h * 0.2), g.quadraticCurveTo(0, h * 0.62, h * 0.06, h * 0.2), g.fill(), (g.fillStyle = LIME), g.beginPath(), g.moveTo(0, -h * 0.3), g.quadraticCurveTo(h * 0.15, -h * 0.05, h * 0.09, h * 0.2), g.lineTo(-h * 0.09, h * 0.2), g.quadraticCurveTo(-h * 0.15, -h * 0.05, 0, -h * 0.3), g.fill(), (g.fillStyle = "#fff"), g.beginPath(), g.arc(0, -h * 0.03, h * 0.045, 0, 7), g.fill(), g.restore();
      (g.fillStyle = "#fff6dc"), (g.textAlign = "center"), (g.font = `italic 900 ${h * 0.15}px system-ui, sans-serif`), g.fillText("THE LAST SEND", w / 2, h * 0.9);
    }, { glow: 1.15, px: 1024 });
    for (const x of [-13, -5, 5, 13]) D.lattice("#4a5157", [x, 0, -31.2], [x, 14.6, -30.3], 0.7, { bay: 1.6 }), D.tube("painted", "#4a5157", [[x, 0.1, -34], [x, 11, -30.6]], 0.13);
    D.box("painted", DARK, [0, 15.1, -29.5], [30.6, 0.3, 1.3], { r: 0.05 }), D.box("painted", DARK, [0, 2.95, -29.5], [30.6, 0.3, 1.3], { r: 0.05 });
    D.sign([0, 4.45, 17.55], [10, 1.15], words("SNACKS", { bg: "#2a0b1a", fg: "#ffd23a", edge: "#ff3f8e" }), { rot: [0, PI, 0], glow: 1.2 });
    for (let k = 0; k < 14; k++) { const g = new THREE.CylinderGeometry(1.2, 1.2, 1.15, 8, 1, true, -PI / 2, PI / 2.1).rotateZ(PI / 2); D.put("cloth", k % 2 ? PEARL : "#c8102e", g.translate(-7.5 + k * 1.15, 1.95, 17.85), null, null, { y0: -3 }); }
    for (let row = 0; row < 3; row++) for (let c = 0; c < 5; c++) { const x = -20 + c * 8, z = -14 + row * 9; D.turn("matte", "#8f8c86", [x, 0, z], [[0.3, 0], [0.26, 0.14], [0, 0.16]], { seg: 14 }), D.tube("metal", STEEL, [[x, 0.1, z], [x, 1.35, z]], 0.04), D.box("painted", "#d8d2c2", [x, 1.35, z], [0.2, 0.28, 0.14], { r: 0.05 }), D.box("matte", "#33302b", [x, 1.35, z - 0.075], [0.14, 0.18, 0.01], { r: 0.004, seg: 1 }); }
    for (const [a, b] of [[[-26, 4.6, -16], [-26, 4.6, 16]], [[27, 4.6, -16], [27, 4.6, 16]]]) { for (const p of [a, b]) D.tube("painted", DARK, [[p[0], 0, p[2]], p], 0.08); rope(D, a, b, 1, 0.015, "#26292c"); for (let k = 1; k < 16; k++) { const t = k / 16; D.ball("glow", "#ffe2ae", [a[0], 4.52 - 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t], 0.09, { seg: 8 }); } }
  },
  mall(D) {
    D.skip({ shape: () => true, post: (p, m) => m === "rust" });
    const Y = "#f0a51e";
    D.lattice(Y, [8, 12, -4], [8, 27, -4], 1, { bay: 1.1, r: 0.07 }), D.lattice(Y, [8, 27.6, -4], [-12, 27.6, -4], 0.9, { bay: 1.1 }), D.lattice(Y, [8, 27.6, -4], [14, 27.6, -4], 0.9, { bay: 1.1 }), D.lattice(Y, [8, 28, -4], [8, 31, -4], 0.6, { bay: 1 });
    for (const x of [-11, 13.6]) D.tube("metal", DARK, [[8, 31, -4], [x, 28.1, -4]], 0.05);
    D.box("matte", "#8f8c86", [13, 26.6, -4], [1.8, 1.6, 1.3], { r: 0.06 }), D.box("painted", Y, [8.9, 26.2, -3], [1.2, 1.6, 1.1], { r: 0.1 }), D.box("pane", "#1b242b", [8.9, 26.4, -2.44], [1, 0.9, 0.05], { r: 0.02 }), D.tube("metal", DARK, [[-6, 27, -4], [-6, 19.4, -4]], 0.03), D.box("painted", Y, [-6, 19.2, -4], [0.4, 0.5, 0.3], { r: 0.08 });
    for (const y of [17.9]) for (let k = 0; k < 3; k++) D.box("metal", "#7b4a30", [-6, y + k * 0.24, -4 + (k - 1) * 0.1], [6, 0.2, 0.2], { r: 0.02, seg: 1 }); // its load of beams
    for (const s of [-2.6, 2.6]) D.tube("metal", DARK, [[-6, 19, -4], [-6 + s, 18.5, -4]], 0.025);
    for (const x of [-13.6, -7, 0, 7, 13.6]) for (const z of [-9.6, 0, 9.6]) if (!(z === 9.6 && x > -12 && x < -2)) for (const [a, b] of [[-0.25, -0.25], [0.25, -0.25], [0.25, 0.25], [-0.25, 0.25]]) D.tube("metal", "#8a5a3c", [[x + a, 12, z + b], [x + a * 1.05, 12.8 + h1(x, a) * 0.5, z + b * 1.05 + (h1(z, b) - 0.5) * 0.12]], 0.022, { sides: 5 }); // the bars for a floor that never came
    for (const y of [4, 8]) { D.sign([0, y + 0.55, -1.57], [5.8, 0.9], words("COMING SOON", { bg: "#e9e4d8", fg: GREEN }), {}); for (const [x0, x1, z] of [[-3.6, 3.6, -9.85], [-13.6, 3.6, 9.85]]) for (const h of [0.55, 1.05]) D.tube("painted", Y, [[x0, y + h, z], [x1, y + h, z]], 0.03); }
    for (const [x, z, w, y] of [[-10.4, -10.08, 6, 4.2], [10.4, 10.08, 6, 8.2]]) surf(D, "cloth", "#4c8a58", (u, v) => [x + (u - 0.5) * w, y + 3.4 - v * 3.3, z + 0.12 * Math.sin(u * 14 + v * 3) * v], 20, 8);
    for (const [x, z] of [[-17, 4], [-17, 6.2], [17, -7]]) for (let k = 0; k < 4; k++) D.box("wood", k % 2 ? "#a9834f" : "#94734a", [x, 0.09 + k * 0.15, z], [1.4, 0.12, 1.1], { r: 0.015, seg: 1 }), k > 1 || D.box("matte", "#bcb6aa", [x + 0.02, 0.75 + k * 0.28, z], [1.2, 0.26, 0.94], { r: 0.03, seg: 1 });
  },
  treehouse(D) {
    const y = 6;
    D.skip({ shape: () => true, post: (p, m) => m === "darkwood" && p[2] > 1 });
    boards(D, take(D, (b, m) => m === "planks" && b[5] - b[4] < 0.35 && b[4] > 5 && Math.min(b[2] - b[0], b[3] - b[1]) < 1.6));
    const nets = take(D, (b, m) => m === "wood" && Math.min(b[2] - b[0], b[3] - b[1]) < 0.15 && b[4] > 5.5);
    for (const b of nets) { const [x, z, w, d] = cxz(b), ax = w > d, L = Math.max(w, d), at = (t, h) => (ax ? [x - L / 2 + L * t, h, z] : [x, h, z - L / 2 + L * t]); rope(D, at(0, y + 1.02), at(1, y + 1.02), 0.1, 0.035), rope(D, at(0, y + 0.55), at(1, y + 0.55), 0.06, 0.02); const n = Math.round(L / 0.5); for (let k = 0; k < n; k++) D.tube("cloth", "#b79a66", [at(k / n, y + 0.02), at((k + 0.5) / n, y + 0.97 - 0.4 * (k / n) * (1 - k / n)), at((k + 1) / n, y + 0.02)], 0.013, { sides: 4, straight: true, n: 2 }); }
    fence(D, take(D, (b, m) => m === "planks" && b[4] > 5.9 && Math.min(b[2] - b[0], b[3] - b[1]) < 0.35 && b[5] - b[4] > 0.6));
    [[-12, -10], [12, -10], [12, 10], [-12, 10]].forEach(([x, z], i) => {
      const g = turned([[2.7, -0.4], [2.25, 0.25], [1.86, 1.1], [1.68, 2.6], [1.6, 6], [1.5, 10], [1.15, 14], [0.7, 17.4], [0, 18]], 30), P = g.attributes.position;
      for (let k = 0; k < P.count; k++) { const px = P.getX(k), py = P.getY(k), pz = P.getZ(k), a = Math.atan2(pz, px), f = 1 + 0.05 * Math.sin(a * 9 + Math.sin(py * 0.5) * 2) + 0.035 * Math.sin(a * 17 + py) + Math.max(0, 1 - py / 1.9) * 0.3 * Math.max(0, Math.sin(a * 5 + i)); P.setX(k, px * f), P.setZ(k, pz * f); }
      g.computeVertexNormals(), D.put("bark", "#84664a", g, [x, 0, z]);
      const balls = [[x, 17.2, z, 4.6]];
      for (let k = 0; k < 7; k++) { const a = k * 0.9 + i, h = 9.6 + k * 0.9, r = 5.4 - k * 0.3, e = [x + Math.cos(a) * r, h + 3.6, z + Math.sin(a) * r]; D.tube("bark", "#84664a", [[x + Math.cos(a) * 1.1, h, z + Math.sin(a) * 1.1], [x + Math.cos(a) * r * 0.55, h + 1.5, z + Math.sin(a) * r * 0.55], e], 0.34 - k * 0.02, { sides: 8 }), balls.push([e[0], e[1] + 0.6, e[2], 2.7 + h1(k, i)]); }
      crown(D, balls, i * 31);
      for (let k = 0; k < 4; k++) { const a = k * 1.57 + 0.78; D.tube("wood", "#6d5136", [[x + Math.cos(a) * 1.55, y - 2.6, z + Math.sin(a) * 1.55], [x + Math.cos(a) * 3.7, y - 0.25, z + Math.sin(a) * 3.7]], 0.13); }
      for (const [a, b] of [[-2.8, -2.8], [2.8, 2.8]]) lamp(D, x + a, y + 1.55, z + b), D.tube("wood", "#6d5136", [[x + a, y, z + b], [x + a, y + 1.7, z + b]], 0.045);
    });
    bunting(D, [-9, 9.6, -10], [9, 9.6, -10], 18, [LIME, PEARL, GOLD]), bunting(D, [-9, 9.6, 10], [9, 9.6, 10], 18, [LIME, PEARL, GOLD]);
  },
  radar(D) {
    D.skip({ shape: (s) => s.kind === "dish", post: (p) => p[2] === 0.3 && p[4] === 24 });
    for (const [x, z, a] of [[-20, -10, 0.4], [0, -22, 1.6], [20, -8, 2.6]]) {
      D.turn("painted", "#5a6168", [x, 6, z], [[0.95, 0], [0.95, 0.12], [0.6, 0.3], [0.5, 2.6], [0.8, 2.8], [0.8, 3.05], [0, 3.05]], { seg: 24 });
      D.turning([x, 9.05, z], "y", 0.15, (o) => {
        for (const s of [-1, 1]) D.cut("painted", "#8d959c", [0, 0, s * 0.85], [[-0.55, 0], [0.55, 0], [0.3, 2.2], [-0.3, 2.2]], 0.16, { ...o, bevel: 0.03 });
        const into = []; dish(D, 5.5, { into });
        const M = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationZ(-0.85).setPosition(0.5, 2.5, 0));
        for (const [f, g] of into) o.into.push([f, g.applyMatrix4(M)]);
        D.box("painted", "#5a6168", [-1.3, 2.1, 0], [1.2, 0.9, 1.1], { ...o, r: 0.08 });
      });
    }
    D.lattice("#c23b2c", [9, 0, 9], [9, 12, 9], 0.55, { bay: 1 }), D.lattice(PEARL, [9, 12, 9], [9, 24, 9], 0.45, { bay: 1 });
    for (let k = 0; k < 3; k++) rope(D, [9, 22, 9], [9 + Math.cos(k * 2.1 + 1) * 13, 0.1, 9 + Math.sin(k * 2.1 + 1) * 13], 0.4, 0.018, "#3b4046");
    for (const [x, z] of [[-3.5, 8], [0, 9.6], [4.4, 5.4]]) D.box("painted", "#cfd3cf", [x, 3.62, z], [1.3, 0.75, 0.9], { r: 0.06 }), D.turn("matte", DARK, [x, 4.0, z], [[0.34, 0], [0.34, 0.03], [0, 0.03]], { seg: 16 });
    for (let k = 0; k < 4; k++) D.box("painted", "#3f5a48", [-4.6 + k * 1.05, 0.95, 11.2], [0.95, 1.9, 0.7], { r: 0.04 }), D.box("glow", k % 2 ? "#7bff8a" : "#ffb84a", [-4.6 + k * 1.05, 1.5, 10.84], [0.6, 0.06, 0.02], { r: 0.005, seg: 1 });
    D.sign([0, 2.72, 3.84], [3.4, 0.5], words("LISTENING POST", { bg: "#16301c", fg: PEARL }), { rot: [0, PI, 0] });
  },
  lighthouse(D) {
    D.skip({ shape: (s) => !s.beam });
    const g = D.def.marks.shapes.find((s) => s.kind === "cone"), top = g.y - 4.2, z = -4;
    rocks(D, take(D, (b, m) => m === "stone" && b[5] - b[4] > 1.2), { color: "#8d8b84", rough: 0.42, lean: 0.4 });
    D.turn("painted", "#eef0ee", [0, top, z], [[2.3, 0], [2.3, 0.35], [2.1, 0.5]], { seg: 36 }), D.turn("glass", "#dff4ff", [0, top + 0.5, z], [[2.02, 0], [2.02, 2.7]], { seg: 12 });
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; D.tube("painted", "#1f4a2c", [[Math.cos(a) * 2.04, top + 0.4, z + Math.sin(a) * 2.04], [Math.cos(a) * 2.04, top + 3.25, z + Math.sin(a) * 2.04]], 0.045, { sides: 6 }); }
    for (const h of [1.85, 3.2]) D.put("painted", "#1f4a2c", new THREE.TorusGeometry(2.04, 0.045, 6, 36).rotateX(PI / 2), [0, top + h, z]);
    D.turn("crystal", "#e6f7ff", [0, top + 0.7, z], [[0.5, 0], [0.75, 0.3], [0.6, 0.45], [0.95, 0.75], [0.8, 0.9], [1.02, 1.15], [0.8, 1.4], [0.95, 1.55], [0.6, 1.85], [0.75, 2], [0.5, 2.3]], { seg: 28 }), D.ball("glow", "#fff2b8", [0, top + 1.85, z], 0.42);
    D.turn("painted", "#c8102e", [0, top + 3.2, z], [[2.45, 0], [2.4, 0.16], [2.05, 0.6], [1.3, 1.15], [0.42, 1.5], [0.3, 1.85], [0.36, 2.05], [0, 2.3]], { seg: 36 }), D.tube("metal", STEEL, [[0, top + 5.4, z], [0, top + 7, z]], 0.035);
    D.box("stone", "#9a5a44", [12.6, 4, 8.6], [0.9, 2, 0.9], { r: 0.03 }), D.box("matte", "#bcb6aa", [12.6, 5.05, 8.6], [1.1, 0.14, 1.1], { r: 0.03 });
    D.stones(80, 9, 28, ["#96948d", "#7f7d77"], { small: 0.14, big: 1.1 });
    for (const [x, w] of [[15, 0], [16.4, 0.3]]) D.put("gloss", w ? "#c8102e" : PEARL, new THREE.TorusGeometry(0.36, 0.1, 10, 26), [x - 1.02 + (w ? 0.1 : 0), 1.5, 4.0 - 0.12 - w * 0.2]);
  },
  trainwreck(D) {
    D.skip({ shape: () => true });
    rocks(D, take(D, (b, m) => m === "black" && Math.abs(b[5] - 1.3) < 0.01), { color: "#23252a", rough: 0.4, lean: 0.7, step: 0.35 });
    for (let k = 0; k < 57; k++) { const x = -34 + k * 1.2, w = Math.abs(x) < 6 ? 0.5 : 0.08; D.box("wood", k % 3 ? "#54402e" : "#614a35", [x, 0.05 + h1(k) * w * 0.2, (h1(k, 2) - 0.5) * w * 1.6], [0.26, 0.16, 2.7], { r: 0.025, seg: 1, rot: [0, (h1(k, 3) - 0.5) * w * 1.3, 0] }); }
    for (const s of [-0.75, 0.75]) for (const pts of [[[-34, 0.2, s], [-14, 0.2, s], [-6, 0.22, s + 0.05], [-3, 0.5, s + 0.8], [-0.6, 1.5, s + 2]], [[3.4, 1.1, s - 2.4], [5, 0.4, s - 0.9], [8, 0.2, s], [20, 0.2, s], [34, 0.2, s]]]) D.tube("metal", "#8a7f76", pts, 0.065, { sides: 6, n: 26 });
    // the cars' running gear, their stripes and rails
    const gear = (x, z, ax, out) => { for (const e of [-0.85, 0.85]) for (const s of [-1, 1]) { const at = ax ? [x + e, 0.46, z + s * out] : [x + s * out, 0.46, z + e]; D.turn("metal", "#6d7276", at, [[0, -0.07], [0.46, -0.07], [0.46, 0], [0.4, 0.04], [0.34, 0], [0.14, 0], [0.12, 0.08], [0, 0.08]], { rot: ax ? [s * PI / 2, 0, 0] : [0, 0, -s * PI / 2], seg: 24 }); } for (const s of [-1, 1]) D.box("metal", "#33373a", ax ? [x, 0.55, z + s * (out + 0.1)] : [x + s * (out + 0.1), 0.55, z], ax ? [2.5, 0.3, 0.12] : [0.12, 0.3, 2.5], { r: 0.04 }); };
    for (const [x0, z0, x1, z1, c] of [[-32, -3, -20, 0.2, PEARL], [-18, -1, -6, 2.2, GOLD], [-3.4, -8, -0.2, 4, PEARL], [3, -5.5, 15, -2.3, "#2b2f33"]]) {
      const ax = x1 - x0 > z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, L = ax ? x1 - x0 : z1 - z0, W = (ax ? z1 - z0 : x1 - x0) / 2;
      for (const e of [-1, 1]) gear(ax ? cx + e * (L / 2 - 4.4) : cx, ax ? cz : cz + e * (L / 2 - 4.4), ax, W + 0.12);
      for (const s of [-1, 1]) for (const [h, t] of [[2.45, 0.1], [0.98, 0.07]]) for (const [a, b] of h > 2.1 ? [[-L / 2, L / 2]] : [[-L / 2 + 2.65, L / 2 - 2.65]]) D.box("painted", c, ax ? [cx + (a + b) / 2, h, cz + s * (W + 0.11)] : [cx + s * (W + 0.11), h, cz + (a + b) / 2], ax ? [b - a, t, 0.05] : [0.05, t, b - a], { r: 0.015, seg: 1 });
      for (let k = 0; k < 6; k++) { const t = -L / 2 + (k + 0.5) * (L / 6); D.box("painted", "#4a5157", ax ? [cx + t, 3.12, cz] : [cx, 3.12, cz + t], ax ? [0.7, 0.16, 0.5] : [0.5, 0.16, 0.7], { r: 0.05 }); }
    }
    // the engine: boiler, stack, domes, wheels and rods, a lamp and a cowcatcher
    D.turn("painted", "#22262b", [25.5, 2.3, -0.2], [[0, 0], [1.75, 0], [1.9, 0.15], [1.9, 7.2], [1.78, 7.5], [1.2, 7.65], [0, 7.7]], { rot: [0, 0, PI / 2], seg: 40 });
    for (const x of [18.6, 20.6, 22.6, 24.6]) D.turn("gold", "#c9963f", [x, 2.3, -0.2], [[1.89, 0], [1.94, 0.03], [1.94, 0.13], [1.89, 0.16]], { rot: [0, 0, PI / 2], seg: 40 });
    D.turn("painted", "#22262b", [19.2, 4.05, -0.2], [[0.5, 0], [0.46, 0.4], [0.44, 1.3], [0.72, 1.9], [0.78, 2.15], [0.6, 2.2], [0.4, 2]], { seg: 26 }), D.turn("gold", "#c9963f", [21.6, 4.1, -0.2], [[0.62, 0], [0.6, 0.5], [0.4, 0.85], [0, 0.95]], { seg: 24 }), D.turn("gold", "#c9963f", [23.8, 4.1, -0.2], [[0.5, 0], [0.5, 0.35], [0.3, 0.6], [0, 0.7]], { seg: 24 });
    D.turn("gold", "#c9963f", [18.1, 4.3, -0.2], [[0.36, 0], [0.4, 0.3], [0.32, 0.4]], { rot: [0, 0, PI / 2], seg: 20 }), D.ball("glow", "#ffe2ae", [17.8, 4.3, -0.2], 0.24);
    for (const s of [-1, 1]) {
      const z = -0.2 + s * 2.14;
      for (const x of [21, 23.4, 25.8]) { D.put("metal", "#8a2a22", new THREE.TorusGeometry(0.88, 0.1, 8, 30), [x, 0.98, z]); for (let k = 0; k < 10; k++) D.tube("metal", "#8a2a22", [[x, 0.98, z], [x + Math.cos(k * 0.628) * 0.85, 0.98 + Math.sin(k * 0.628) * 0.85, z]], 0.035, { sides: 5 }); D.turn("metal", "#c9ced6", [x, 0.98, z], [[0.2, -0.1], [0.2, 0.1], [0, 0.12]], { rot: [s * PI / 2, 0, 0], seg: 14 }); }
      D.box("metal", "#c9ced6", [23.4, 0.72, z + s * 0.14], [5.2, 0.16, 0.08], { r: 0.03 }), D.turn("metal", "#33373a", [18.9, 0.98, z], [[0, -0.7], [0.42, -0.7], [0.42, 0.7], [0, 0.7]], { rot: [0, 0, PI / 2], seg: 20 }), D.tube("metal", "#c9963f", [[18.4, 3.3, -0.2 + s * 1.98], [26, 3.3, -0.2 + s * 1.98]], 0.035);
    }
    for (let k = -4; k <= 4; k++) D.tube("metal", "#8a2a22", [[17.9, 1.25, -0.2 + k * 0.2], [16.5, 0.16, -0.2 + k * 0.42]], 0.05, { sides: 6 });
    scrap(D, 26, 6, 32, 11, ["#9c3328", "#2f5f8c", STEEL, "#c99a2c"]);
  },
  trenches(D) {
    rocks(D, take(D, (b, m) => m === "dirt" && Math.min(b[2] - b[0], b[3] - b[1]) > 10), { color: "#7c6a4c", rough: 0.42, lean: 0.8 });
    for (const s of [-1, 1]) for (let k = 0; k < 11; k++) for (const ax of [0, 1]) { const t = -7.6 + k * 1.5; if (ax && Math.abs(t) < 1.5) continue; D.turn("wood", "#6b4f35", ax ? [t, 0, s * 8.12] : [s * 8.12, 0, t], [[0.12, 0], [0.12, 2.25 + h1(k, s) * 0.25], [0, 2.4 + h1(k, s) * 0.25]], { seg: 9 }); } // the logs that hold it
    for (let k = 0; k < 5; k++) { // wire, coiled between its stakes
      const a = k * 1.256 + 0.5, x0 = Math.cos(a) * 27, z0 = Math.sin(a) * 27, dx = -Math.sin(a), dz = Math.cos(a), L = 8, n = 15;
      D.tube("metal", "#6f6a62", Array.from({ length: n * 6 }, (_, i) => { const t = i / (n * 6), q = t * n * TAU; return [x0 + dx * (t - 0.5) * L + Math.cos(a) * Math.cos(q) * 0.42, 0.44 + Math.sin(q) * 0.42, z0 + dz * (t - 0.5) * L + Math.sin(a) * Math.cos(q) * 0.42]; }), 0.012, { sides: 3, n: n * 12 });
      for (const e of [-0.5, 0, 0.5]) D.tube("wood", "#6b4f35", [[x0 + dx * e * L, 0, z0 + dz * e * L], [x0 + dx * e * L + 0.05, 1.1, z0 + dz * e * L]], 0.05, { sides: 6 });
    }
    for (const [x0, z0] of [[-6.5, -6.5], [1.5, 1.5]]) surf(D, "net", "#5f7440", (u, v) => { const a = (u - 0.5) * 7.4, b = (v - 0.5) * 7.4, e = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2; return [x0 + 2.5 + a, 5.14 + 0.16 * (1 - e) + 0.07 * Math.sin(a * 2.3) * Math.cos(b * 2.1) - Math.max(0, e - 0.76) * 3.6, z0 + 2.5 + b]; }, 26, 26);
    D.tube("painted", DARK, [[-7, 2.4, 7], [-7, 8.6, 7]], 0.05), surf(D, "cloth", GREEN, (u, v) => [-7 + u * 2.4, 8.5 - v * 1.4 + 0.12 * Math.sin(u * 5), 7 + 0.2 * Math.sin(u * 6 + v)], 14, 6), D.sign([-5.8, 7.8, 7.24], [1.5, 0.9], words("GO", { fg: LIME, size: 0.8 }), { both: true });
    for (const [x, z] of [[12, 14], [-15, -12], [16, -3]]) for (let k = 0; k < 3; k++) D.box("wood", k % 2 ? "#5e6b3f" : "#6a7747", [x + (k === 2 ? 0.1 : k * 0.95), k === 2 ? 0.75 : 0.25, z], [0.88, 0.48, 0.56], { r: 0.03 }), D.box("metal", "#33373a", [x + (k === 2 ? 0.1 : k * 0.95), k === 2 ? 0.86 : 0.36, z + 0.29], [0.16, 0.1, 0.03], { r: 0.01, seg: 1 });
  },
  balloons(D) {
    const balls = D.def.marks.shapes.filter((s) => s.kind === "sphere"), y = balls[0].y - 10;
    D.skip({ shape: (s) => s.kind === "sphere" || s.kind === "cone" });
    boards(D, take(D, (b, m) => m === "planks" && b[5] - b[4] < 0.25 && Math.abs(b[5] - y) < 0.01 && Math.min(b[2] - b[0], b[3] - b[1]) < 1.5));
    fence(D, take(D, (b, m) => m === "wood" && b[4] > y - 0.1 && Math.min(b[2] - b[0], b[3] - b[1]) < 0.35 && b[5] - b[4] > 0.6), { cane: true });
    const pop = [["#d8224a", PEARL], ["#f2b51f", "#d8224a"], ["#2f7fc0", PEARL], ["#5fae2e", "#f2e23a"]];
    balls.forEach(({ x, z }, i) => {
      const prof = [[1.05, 4.0], [1.15, 4.3], [1.9, 5.5], [3.2, 7.2], [4.5, 9], [5.3, 10.8], [5.5, 12.2], [5.2, 13.6], [4.4, 14.9], [3.1, 15.9], [1.5, 16.45], [0, 16.6]], G = 16;
      for (let k = 0; k < G; k++) { // sixteen gores, each filled out a little on its own
        const a0 = (k / G) * TAU, P = [], U = [], I = [], m = 6, n = 26, curve = new THREE.SplineCurve(prof.map(([r, h]) => new THREE.Vector2(r, h)));
        for (let q = 0; q <= n; q++) { const c = curve.getPoint(q / n); for (let j = 0; j <= m; j++) { const t = j / m, a = a0 + (t / G) * TAU, R = Math.max(0, c.x) * (1 + 0.035 * Math.sin(t * PI)); P.push(x + Math.cos(a) * R, y + c.y, z + Math.sin(a) * R), U.push(t, q / 4); } }
        for (let q = 0; q < n; q++) for (let j = 0; j < m; j++) { const a = q * (m + 1) + j, b = a + m + 1; I.push(a, b, b + 1, a, b + 1, a + 1); }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setIndex(I), g.computeVertexNormals(), D.put("cloth", pop[i][k % 2], g, null, null, { y0: -9 });
      }
      for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; D.tube("metal", STEEL, [[x + Math.cos(a) * 3.35, y + 1, z + Math.sin(a) * 3.35], [x + Math.cos(a) * 1.05, y + 4.05, z + Math.sin(a) * 1.05]], 0.025, { sides: 5 }); }
      D.put("metal", STEEL, new THREE.TorusGeometry(1.06, 0.05, 6, 30).rotateX(PI / 2), [x, y + 4.02, z]), D.turn("metal", STEEL, [x, y + 3.15, z], [[0.1, 0], [0.3, 0.1], [0.3, 0.5], [0.22, 0.5], [0.2, 0.15]], { seg: 16 }), D.turn("glow", "#ffb24a", [x, y + 3.5, z], [[0.16, 0], [0.19, 0.3], [0.1, 0.8], [0, 1.2]], { seg: 12 });
      for (const s of [-1, 1]) D.tube("metal", STEEL, [[x, y + 3.2, z], [x + s * 0.72, y + 4, z]], 0.03), D.tube("metal", STEEL, [[x, y + 3.2, z], [x, y + 4, z + s * 0.72]], 0.03);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, q = [Math.cos(a), Math.sin(a)], e = 2.56 / Math.max(Math.abs(q[0]), Math.abs(q[1])); D.turn("cloth", "#b3a27c", [x + q[0] * e, y - 0.62, z + q[1] * e], [[0, 0], [0.16, 0.05], [0.2, 0.25], [0.12, 0.45], [0.05, 0.5]], { seg: 10 }); } // its ballast
      D.box("cloth", "#a67c45", [x, y - 0.2, z], [5.15, 0.34, 5.15], { r: 0.1 });
      for (let k = 0; k < 4; k++) rope(D, [x + (k % 2 ? 2.5 : -2.5), y - 0.3, z + (k > 1 ? 2.5 : -2.5)], [x + (k % 2 ? 6 : -6), 0.05, z + (k > 1 ? 6 : -6)], 0.5);
    });
  },
  toybox(D) {
    D.skip({ shape: () => true, post: (p, m) => m === "wood" });
    const pop = { red: "#e2342d", blue: "#2f7fd8", yellow: "#f6c21c", green: "#3fae3a" }, L = "SENDITSEND";
    take(D, (b) => Math.abs(b[2] - b[0] - 3) < 0.01 && Math.abs(b[5] - b[4] - 3) < 0.01).forEach((b, i) => {
      const [x, z] = cxz(b), y = b[4] + 1.5, c = pop[MATS[b[6]]] ?? "#e2342d";
      D.box("gloss", "#f3e3c2", [x, y, z], [2.98, 2.98, 2.98], { r: 0.16, seg: 4 });
      for (let s = 0; s < 4; s++) { const M = new THREE.Matrix4().makeRotationY((s * PI) / 2).setPosition(x + Math.sin((s * PI) / 2) * 1.5, y, z + Math.cos((s * PI) / 2) * 1.5); for (const [px, py, w, h] of [[0, 1.2, 2.66, 0.24], [0, -1.2, 2.66, 0.24], [1.2, 0, 0.24, 2.4], [-1.2, 0, 0.24, 2.4]]) D.put("gloss", c, softBox(w, h, 0.09, 0.035, 2).translate(px, py, 0).applyMatrix4(M), null, null, { y0: -9 }); glyph(D, L[(i + s) % L.length], c, M, 1.6); }
    });
    // the duck, the rings, the crayons
    const Y = "#ffd021";
    D.ball("gloss", Y, [12, 2.55, 8], [3.7, 2.6, 3.05], { seg: 40 }), D.ball("gloss", Y, [13.6, 6.5, 8], 2.15, { seg: 36 }), D.ball("gloss", Y, [12.9, 4.6, 8], [1.7, 1.2, 1.6]);
    D.cut("gloss", Y, [12, 2.55, 8], [[-2.4, 0.9], [-4.9, 2.9, -3.6, 1.4], [-3.4, -0.2, -4.6, 0.8], [-1.6, -0.8]], 1.5, { bevel: 0.4 });
    for (const s of [-1, 1]) D.ball("gloss", "#f5bd12", [11.6, 3.2, 8 + s * 2.75], [1.9, 1.15, 0.5], { rot: [0, 0, 0.2] }), D.ball("gloss", "#ffffff", [15.05, 7.25, 8 + s * 1.05], 0.5), D.ball("gloss", "#111418", [15.42, 7.3, 8 + s * 1.2], 0.3), D.ball("gloss", "#ffffff", [15.66, 7.42, 8 + s * 1.2], 0.09);
    D.ball("gloss", "#ff7f16", [15.9, 6.45, 8], [1.05, 0.26, 0.85]), D.ball("gloss", "#f26a08", [15.75, 6.1, 8], [0.85, 0.2, 0.68]);
    ["#e2342d", "#ff8a1f", "#f6c21c", "#3fae3a", "#2f7fd8"].forEach((c, i) => D.put("gloss", c, new THREE.TorusGeometry(2.6 - i * 0.35, 0.64, 20, 56).rotateX(PI / 2), [10, 0.7 + i * 1.3, -12]));
    D.turn("gloss", "#f3e3c2", [10, 0, -12], [[2.4, 0], [2.4, 0.2], [0.55, 0.3], [0.5, 7.2]], { seg: 28 }), D.ball("gloss", "#e2342d", [10, 7.6, -12], 0.85);
    [[-2, 14, "#e2342d"], [2, 15, "#2f7fd8"], [6, 13.5, "#3fae3a"]].forEach(([x, z, c]) => { D.turn("gloss", c, [x, 0, z], [[0, 0], [0.78, 0], [0.8, 0.05], [0.8, 6.0], [0.72, 6.04], [0.24, 7.55], [0.2, 7.7], [0, 7.72]], { seg: 32 }), D.turn("matte", new THREE.Color(c).lerp(new THREE.Color("#fff"), 0.62), [x, 0, z], [[0.815, 0.7], [0.815, 5.3]], { seg: 32 }); for (const h of [0.95, 1.15, 4.85, 5.05]) D.turn("matte", "#1b1e24", [x, h, z], [[0.82, 0], [0.822, 0.08]], { seg: 32 }); D.turn("matte", "#1b1e24", [x, 3, z], [[0.5, -1.25], [0.822, -1.1], [0.822, 1.1], [0.5, 1.25]], { seg: 14, arc: 1.4, from: -2.2 }); });
    for (const [x, z, c, a] of [[-4, 8, "#2f7fd8", 0.4], [3, -6, "#e2342d", 1.2], [18, -6, "#3fae3a", 2]]) { D.box("gloss", c, [x, 0.42, z], [2.6, 0.84, 1.3], { r: 0.05, rot: [0, a, 0] }); for (const i of [-1.5, -0.5, 0.5, 1.5]) for (const j of [-0.5, 0.5]) { const u = i * 0.64, v = j * 0.64; D.turn("gloss", c, [x + Math.cos(a) * u + Math.sin(a) * v, 0.84, z - Math.sin(a) * u + Math.cos(a) * v], [[0.2, 0], [0.2, 0.15], [0.17, 0.18], [0, 0.18]], { seg: 16 }); } } // bricks to step on
    for (let k = 0; k < 9; k++) { const x = -3 + h1(k) * 16, z = -3 + h1(k, 1) * 9; D.ball("crystal", ["#ff8a8a", "#8ad0ff", "#c8ff8a"][k % 3], [x, 0.24, z], 0.24, { seg: 18 }); }
  },
  monoliths(D) {
    D.skip({ shape: () => true });
    const st = take(D, (b, m) => m === "stone");
    st.forEach((b, i) => D.rock(b, { seed: i * 5 + 2, rough: b[4] > 5 ? 0.1 : 0.15, lean: b[4] > 5 ? 0 : 0.12, step: 0.34, sink: b[4] > 5 ? 0 : 0.6, color: ["#8f8d86", "#85857f", "#98958b"][i % 3] }));
    st.filter((b) => b[4] < 1).forEach((b, i) => { // a line of light cut in each, facing the ring's heart
      const [x, z, w, d] = cxz(b), ax = w > d, s = ax ? -Math.sign(z) : -Math.sign(x), M = new THREE.Matrix4().makeRotationY(ax ? (s > 0 ? 0 : PI) : (s * PI) / 2).setPosition(ax ? x : x + s * (w / 2 + 0.13), 0, ax ? z + s * (d / 2 + 0.13) : z);
      for (let k = 0; k < 4; k++) { const h = 2 + k * 1.05, t = (i * 3 + k * 2) % 4, L = [[[-0.2, 0, 0.2, 0.5], [0.2, 0.5, 0.2, -0.1]], [[0, -0.3, 0, 0.5], [-0.25, 0.1, 0.25, 0.1]], [[-0.25, 0.4, 0, -0.1], [0, -0.1, 0.25, 0.4]], [[-0.25, -0.1, 0.25, -0.1], [0, -0.1, 0, 0.45]]][t]; for (const [x0, y0, x1, y1] of L) D.put("glow", "#8fe9ff", new THREE.BoxGeometry(Math.hypot(x1 - x0, y1 - y0) + 0.05, 0.055, 0.05).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, h + (y0 + y1) / 2, 0).applyMatrix4(M)); }
    });
    D.turn("stone", "#99958a", [0, 0, 0], [[6.6, -0.1], [6.5, 0.09], [5.5, 0.09], [5.4, -0.1]], { seg: 72 });
    for (let k = 0; k < 24; k++) { const a = ((k + 0.5) / 24) * TAU; D.box("glow", "#8fe9ff", [Math.cos(a) * 6, 0.1, Math.sin(a) * 6], [0.5, 0.03, 0.08], { rot: [0, -a - PI / 2, 0], r: 0.01, seg: 1 }); }
    D.ball("crystal", "#aee9ff", [0, 2.1, 0], [0.5, 0.95, 0.5], { seg: 6 }), D.ball("glow", "#d9f6ff", [0, 2.1, 0], [0.16, 0.4, 0.16], { seg: 8 });
    D.stones(60, 8, 26, ["#98958b", "#85857f"], { small: 0.1, big: 0.7, keep: (x, z) => Math.abs(Math.hypot(x, z) - 15) > 1.8 });
  },
  elevator(D) {
    D.skip({ post: () => true });
    D.turn("painted", "#dfe4e6", [0, 0, 0], [[2.6, 0], [2.5, 0.3], [1.5, 0.9], [1.12, 2], [1.12, 5.7]], { seg: 28 }), D.turn("painted", "#dfe4e6", [0, 0, 0], [[1.08, 5.9], [1.0, 60], [0.9, 140]], { seg: 20 });
    for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; D.box("metal", "#8d949c", [Math.cos(a) * 1.16, 73, Math.sin(a) * 1.16], [0.24, 134, 0.16], { r: 0.03, seg: 1, rot: [0, -a, 0] }), D.box("glow", "#8ff6ff", [Math.cos(a + 0.78) * 1.07, 73, Math.sin(a + 0.78) * 1.07], [0.05, 134, 0.09], { r: 0.01, seg: 1, rot: [0, -a - 0.78, 0] }); }
    for (let k = 0; k < 22; k++) D.turn("metal", "#6d747b", [0, 9 + k * 6, 0], [[1.02, 0], [1.42, 0.12], [1.42, 0.42], [1.02, 0.54]], { seg: 24 });
    // the car, waiting up its rail
    D.turn("gloss", PEARL, [0, 15.5, 0], [[1.3, 0], [2.3, 0.25], [2.75, 0.9], [2.8, 1.1]], { seg: 40 }), D.turn("pane", "#16303a", [0, 15.5, 0], [[2.78, 1.1], [2.84, 2], [2.76, 2.9]], { seg: 40 }), D.turn("gloss", PEARL, [0, 15.5, 0], [[2.78, 2.9], [2.7, 3.2], [2.1, 3.8], [1.3, 4.05]], { seg: 40 }), D.turn("glow", LIME, [0, 16.55, 0], [[2.82, 0], [2.85, 0.05], [2.82, 0.1]], { seg: 40 });
    for (const [x, z] of [[0, -16], [16, 0], [0, 16], [-16, 0]]) {
      const l = Math.hypot(x, z), ux = x / l, uz = z / l; D.tube("rubber", "#22262b", [[x - ux * 1, 3.9, z - uz * 1], [ux * 9, 5.6, uz * 9], [ux * 4, 9.5, uz * 4], [ux * 1.2, 12, uz * 1.2]], 0.11, { sides: 9 });
      D.turn("gloss", PEARL, [x, 3.72, z], [[1.6, 0], [1.6, 0.3], [1.2, 0.75], [0.5, 1.0], [0, 1.02]], { seg: 28 }), D.turn("glow", LIME, [x, 3.98, z], [[1.6, 0], [1.64, 0.04], [1.6, 0.08]], { seg: 28 });
      for (const s of [-1, 1]) for (const t of [-1, 1]) D.turn("gloss", "#dfe4e6", [x + s * 3.55, 0, z + t * 3.55], [[0.3, 0], [0.3, 3.7], [0, 3.8]], { seg: 14 });
    }
    D.sign([0, 5.2, 3.09], [4.4, 0.55], words("UP IS THE WAY", { bg: INK }), { glow: 1 });
  },
  volcano(D) {
    D.skip({ shape: () => true });
    const blk = take(D, (b, m) => m === "black" || (m === "stone" && b[2] - b[0] > 4 && b[3] - b[1] > 4)), floor = blk.filter((b) => MATS[b[6]] === "stone");
    rocks(D, blk.filter((b) => MATS[b[6]] === "black"), { color: "#57504c", rough: 0.6, lean: 0.75, step: D.phone ? 0.9 : 0.5 }), rocks(D, floor, { color: "#4a413d", rough: 0.2 });
    const lake = new THREE.CircleGeometry(2.75, 40).rotateX(-PI / 2).translate(0, 5.02, 0); D.lava(faced(lake));
    for (let k = 0; k < 18; k++) { const a = (k / 18) * TAU, r = 0.32 + 0.2 * h1(k); D.rock([Math.cos(a) * 2.95 - r, Math.sin(a) * 2.95 - r, Math.cos(a) * 2.95 + r, Math.sin(a) * 2.95 + r, 4.8, 5.05 + r * 0.7], { step: 0.25, rough: 0.14, lean: 0, sink: 0.1, color: "#2a2422" }); }
    // it has run down three of its sides, step to step
    const [o1, o2, o3] = [15, 15 - 3.6, 15 - 7.2].map((v, i) => blk.filter((b) => b[5] === [2.4, 4.8, 7.2][i]).reduce((m, b) => Math.max(m, b[2]), 0) || v);
    for (const [dx, dz, off, w] of [[1, 0, 3.2, 1.3], [-1, 0, -4.4, 1.05], [0, -1, 4, 1.5]]) {
      const run = [[o3 - 1.3, 7.3], [o3 + 0.05, 7.27], [o3 + 0.42, 6.5], [o3 + 0.62, 4.98], [o2 - 0.2, 4.96], [o2 + 0.42, 4.2], [o2 + 0.66, 2.6], [o1 - 0.2, 2.56], [o1 + 0.42, 1.8], [o1 + 0.95, 0.3], [o1 + 2.4, 0.16], [o1 + 4.6, 0.06]], c = new THREE.CatmullRomCurve3(run.map(([d, h], i) => new THREE.Vector3(d, h, off + 0.5 * Math.sin(i * 1.3 + off))), false, "centripetal"), P = [], I = [], n = 60, m = 8;
      for (let i = 0; i <= n; i++) { const p = c.getPoint(i / n), t = c.getTangent(i / n), W = w * (0.75 + 0.35 * Math.sin(i * 0.31 + off) + (i / n) * 0.7); for (let j = 0; j <= m; j++) { const v = j / m - 0.5, up = 0.2 * (1 - 4 * v * v), d = p.x - t.y * up, h = p.y + t.x * up, s = p.z + v * W; P.push(dx * d + dz * s, h, dz * d + dx * s); } }
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; dx ? I.push(a, a + 1, b + 1, a, b + 1, b) : I.push(a, b, b + 1, a, b + 1, a + 1); }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2)), g.setIndex(I), g.computeVertexNormals();
      { const N = g.attributes.normal; let up = 0; for (let i = 0; i < N.count; i++) up += N.getY(i); if (up < 0) { const q = g.index.array; for (let i = 0; i < q.length; i += 3) [q[i], q[i + 1]] = [q[i + 1], q[i]]; g.computeVertexNormals(); } }
      D.lava(faced(g));
    }
    D.stones(110, 18.6, 34, ["#453d3a", "#37312f"], { small: 0.1, big: 0.9 });
  },
  robot(D) {
    const C = "#7d8a93", R = "#a5512c", J = "#3b4248";
    D.skip({ shape: () => true });
    take(D, (b, m) => m === "rust" && (b[2] - b[0] > 2 || b[3] - b[1] > 2 || b[0] < -6.5) && !(b[2] - b[0] < 1.4 && b[3] - b[1] < 1.4 && b[5] - b[4] < 1.4)), take(D, (b, m) => m === "steel" && b[0] === 6 && b[2] === 10);
    // the head, thrown back: a visor still lit, ears, a jaw
    D.box("painted", C, [8, 1.75, 0], [3.98, 3.5, 3.98], { r: 0.75, seg: 6 }), D.box("matte", "#14171a", [9.62, 2.2, 0], [0.9, 1.25, 3.3], { r: 0.3, seg: 4 });
    for (const s of [-1, 1]) D.ball("glow", "#ff4a3a", [10.05, 2.25, s * 0.85], [0.1, 0.34, 0.44], { seg: 16 }), D.turn("metal", J, [8, 1.9, s * 1.92], [[0.95, 0], [0.95, 0.22], [0.7, 0.36], [0.4, 0.36], [0.3, 0.8], [0, 0.85]], { rot: [s * PI / 2, 0, 0], seg: 28 });
    for (let k = -3; k <= 3; k++) D.box("metal", J, [10, 0.85, k * 0.38], [0.12, 0.62, 0.2], { r: 0.04 });
    D.tube("metal", J, [[7.4, 3.4, 0.9], [7, 5, 1.2]], 0.05), D.ball("glow", "#ff4a3a", [7, 5.08, 1.2], 0.15), D.turn("rubber", "#22262b", [5, 1.7, 0], [[1.15, 0], [1.3, 0.25], [1.1, 0.5], [1.3, 0.75], [1.15, 1]], { rot: [0, 0, -PI / 2], seg: 28 });
    // chest: its plates and the reactor
    for (const s of [-1, 1]) D.box("painted", R, [2.9, 4.36, s * 1.75], [3.4, 0.32, 1.9], { r: 0.12, seg: 3 }), D.box("painted", R, [-2.9, 4.36, s * 1.75], [3.2, 0.32, 1.9], { r: 0.12, seg: 3 });
    D.turn("metal", J, [0, 4.25, 0], [[1.55, 0], [1.55, 0.25], [1.3, 0.4], [1.12, 0.3], [1.12, 0.16]], { seg: 40 }), D.turn("glow", LIME, [0, 4.3, 0], [[1.1, 0.1], [0.6, 0.18], [0, 0.18]], { seg: 32 });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; D.box("metal", STEEL, [Math.cos(a) * 0.85, 4.5, Math.sin(a) * 0.85], [0.6, 0.1, 0.12], { rot: [0, -a, 0], r: 0.03 }); }
    for (const s of [-1, 1]) {
      const z = s * 4.8, L = s * 1.5;
      D.box("painted", R, [1.7, 0.8, z], [4.5, 1.58, 1.58], { r: 0.42, seg: 5 }), D.box("painted", C, [-4, 0.8, z], [3.9, 1.58, 1.58], { r: 0.42, seg: 5 }), D.ball("metal", J, [-1.35, 0.79, z], [0.78, 0.8, 0.86], { seg: 26 }), D.ball("painted", C, [4.05, 1, s * 4.1], [1.15, 1.15, 1.15], { seg: 30 });
      for (const x of [0.4, 1.4, 2.4]) D.box("metal", J, [x, 0.8, z], [0.14, 1.64, 1.64], { r: 0.44, seg: 5 });
      D.box("painted", C, [-8, 1, L], [5.6, 1.98, 1.96], { r: 0.5, seg: 5 }), D.ball("metal", J, [-11.2, 1, L], [1, 1, 1], { seg: 28 }), D.box("painted", R, [-14, 1, L], [4.9, 1.98, 1.96], { r: 0.5, seg: 5 }), D.box("painted", J, [-16.7, 1.4, L], [0.9, 2.9, 2.1], { r: 0.3, seg: 4 });
      for (const o of [-0.5, 0.5]) D.tube("metal", STEEL, [[-9.8, 1.6, L + o], [-12.6, 1.6, L + o]], 0.13, { sides: 10 });
    }
    // the hand, open on the ground
    D.box("painted", C, [-9, 0.8, -7.8], [3.98, 1.58, 2.38], { r: 0.4, seg: 4 }), D.turn("metal", J, [-9, 0.8, -6.5], [[0.7, 0], [0.7, 0.9], [0, 0.95]], { rot: [PI / 2, 0, 0], seg: 22 });
    for (const [x0, x1] of [[-11, -10], [-8, -7]]) for (const [z, l, h] of [[-9.75, 1.45, 0], [-11.3, 1.45, 0]]) for (const y of [0.65, 1.95]) D.box("painted", y > 1 ? R : C, [(x0 + x1) / 2, y, z], [0.98, 1.26, l], { r: 0.28, seg: 4 });
    scrap(D, 34, 9, 34, 17, [R, C, J]);
    for (const [x, z, r] of [[18, 4, 1.3], [-25, 3, 1.7], [6, -17, 1]]) { D.put("metal", "#8a7f76", new THREE.TorusGeometry(r, r * 0.17, 8, 32), [x, r * 0.5, z], [1.1, x, 0]); for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, p = new THREE.Vector3(Math.cos(a) * r * 1.2, Math.sin(a) * r * 1.2, 0).applyEuler(new THREE.Euler(1.1, x, 0)); D.box("metal", "#8a7f76", [x + p.x, r * 0.5 + p.y, z + p.z], [r * 0.24, r * 0.24, r * 0.24], { r: 0.03, seg: 1, rot: [1.1, x, a] }); } } // gears
  },
  planecrash(D) {
    const W = "#eef1f0";
    D.skip({ shape: () => true });
    take(D, (b, m) => m === "white"), take(D, (b, m) => m === "steel" && b[5] < 0.5);
    const livery = (zc) => (x, y, z) => (y < 1.1 ? "#c3cace" : y > 1.75 && y < 2.02 ? LIME : y > 1.1 && y < 1.75 ? GREEN : W);
    const inside = ["matte", "#8f9a94"], fus = (xs, zc, at, holes) => { D.hull("painted", xs, at, { holes, inner: inside, color: livery(zc) }); };
    fus(span(-26, -8, 0.5, [-22, -20, -17, -15]), 0, (x) => ringOf(3.18 + (x > -8.3 ? 0.05 : 0), 0.02, 4.28, 1.15, 0.7), [[-22, -20, (z, y) => z < -2.9 && y > 1.1 && y < 2.3], [-17, -15, (z, y) => z < -2.9 && y > 1.1 && y < 2.3], [-20.02, -16.98, (z, y) => z > 2.4 && y < 2.7]]);
    fus(span(-32, -26, 0.4), 0, (x) => { const t = (-26 - x) / 6, k = Math.sqrt(Math.max(0.0001, 1 - t ** 2.1)); return ringOf(3.18 * k + 0.02, 0.02 + 1.3 * t ** 1.6, 4.28 - 1.6 * t ** 1.8 - (1 - k) * 0.6 * t, Math.min(1.15, 1.6 * k + 0.02) * (0.4 + 0.6 * k), Math.min(0.7, 0.9 * k + 0.01)); }, []);
    D.hull("pane", span(-29.9, -28.3, 0.4), (x) => { const t = (-26 - x) / 6, k = Math.sqrt(1 - t ** 2.1), y1 = 4.28 - 1.6 * t ** 1.8 - (1 - k) * 0.6 * t; return ringOf(3.22 * k, 2.45, y1 + 0.03, 1.0 * k, 0.05); }, { color: "#16202a" });
    fus(span(0, 16, 0.5, [5, 7]), 2, () => ringOf(3.18, 0.02, 3.88, 1.1, 0.7, 2), [[5, 7, (z, y) => z < -0.9 && y > 1.1 && y < 2.1]]);
    fus(span(16, 20.5, 0.4), 2, (x) => { const t = (x - 16) / 4.5, k = Math.sqrt(Math.max(0.0001, 1 - t ** 2)); return ringOf(3.18 * k + 0.02, 0.02 + 2.2 * t ** 1.4, 3.88 - 0.4 * t * t, Math.min(1.1, 1.2 * k + 0.02), Math.min(0.7, 0.8 * k + 0.01), 2); }, []);
    hatch(D, -22, -20, 1.2, 2.2, -3.2, "#7f868d", 0.07), hatch(D, -17, -15, 1.2, 2.2, -3.2, "#7f868d", 0.07), hatch(D, 5, 7, 1.2, 2, -1.2, "#7f868d", 0.07), D.tube("metal", "#7f868d", [[-20, 0.1, 3.2], [-20, 2.6, 3.2], [-17, 2.6, 3.2], [-17, 0.1, 3.2]], 0.08, { straight: true, n: 3 });
    for (const [x, zc, top] of [[-8, 0, 4.28], [0, 2, 3.88]]) { D.tube("metal", "#59616a", ringOf(3.2, 0.05, top, 1.15, 0.7, zc).map(([z, y], i) => [x + (h1(i, 7) - 0.4) * 0.7 * (x < -1 ? 1 : -1), y, z]), 0.075, { closed: true, n: 90, sides: 6 }); for (let k = 0; k < 9; k++) { const y = 0.7 + h1(k) * 3, s = k % 2 ? 1 : -1; D.tube("rubber", ["#a3332a", "#1b1d1f", "#c99a2c"][k % 3], [[x, y, zc + s * 2.9], [x + (x < -1 ? 0.7 : -0.7), y - 0.4, zc + s * 2.8], [x + (x < -1 ? 1.1 : -1.1), y - 1 - h1(k, 2) * 0.6, zc + s * 2.95]], 0.022, { sides: 4 }); } }
    for (let k = 0; k < 6; k++) D.tube("metal", "#7f8a84", ringOf(3.02, 0.18, 4.12, 1.05, 0.6).map(([z, y]) => [-24.6 + k * 2.9, y, z]), 0.055, { closed: true, n: 44, sides: 5 }); // its ribs, inside
    for (const x of [-25.2, -24.2, -23.2, -14, -13, -12, -11, -10]) for (const s of [-1, 1]) D.ball("pane", "#1b2a33", [x, 2.75, s * 3.19], [0.2, 0.28, 0.03], { seg: 12 });
    D.cut("painted", GREEN, [0, 0, 2], [[11.4, 3.7], [14.2, 9.6, 13, 6], [14.7, 10.2, 14.4, 10.1], [16.5, 10.2], [17.3, 3.6]], 0.6, { bevel: 0.14 }), D.sign([14.9, 7.3, 1.67], [2.2, 2.2], words("S", { size: 0.95 }), { rot: [0, PI, 0] }), D.sign([14.9, 7.3, 2.33], [2.2, 2.2], words("S", { size: 0.95 }));
    for (const s of [-1, 1]) {
      const z0 = s * 3.15, z1 = s * 20;
      D.box("painted", "#dfe4e6", [-16, 0.225, (z0 + z1) / 2], [8, 0.45, 16.85], { r: 0.17, seg: 4 }), D.box("metal", "#8d949c", [-12.05, 0.23, (z0 + z1) / 2], [0.3, 0.4, 16.6], { r: 0.14, seg: 3 });
      for (const z of [7, 11.5, 16]) D.box("matte", "#59616a", [-19.2, 0.455, s * z], [1.4, 0.012, 0.05], { r: 0.003, seg: 1 }); D.box("matte", "#59616a", [-18.4, 0.455, (z0 + z1) / 2], [0.05, 0.012, 16], { r: 0.003, seg: 1 }), D.box("painted", LIME, [-16, 0.456, s * 19], [7.4, 0.012, 1.1], { r: 0.003, seg: 1 });
      D.turn("painted", W, [-13, 1.75, s * 12], [[1.1, 0.1], [1.32, 0], [1.42, 0.25], [1.4, 1.6], [1.2, 3], [0.9, 3.9], [0.82, 3.9], [0.7, 3.4]], { rot: [0, 0, PI / 2], seg: 36 }), D.turn("metal", "#c9ced6", [-12.95, 1.75, s * 12], [[1.12, 0.25], [1.32, 0.02], [1.42, 0.2]], { rot: [0, 0, PI / 2], seg: 36 }), D.turn("metal", "#3b4248", [-13.35, 1.75, s * 12], [[0, -0.28], [0.18, -0.1], [0.32, 0.2], [1.14, 0.25]], { rot: [0, 0, PI / 2], seg: 26 });
      for (let k = 0; k < 18; k++) { const a = (k / 18) * TAU; D.box("metal", "#6d747b", [-13.3, 1.75 + Math.sin(a) * 0.72, s * 12 + Math.cos(a) * 0.72], [0.05, 0.84, 0.2], { rot: [-a + PI / 2, 0.5, 0], r: 0.01, seg: 1 }); }
    }
    D.sign([-11.4, 3.3, -3.215], [5.6, 0.72], words("SEND AIR CARGO", { fg: GREEN }), { rot: [0, PI, 0] }), scrap(D, 40, 6, 34, 23, [W, "#8d949c", GREEN]);
  },
  stilts(D) {
    const y = 3;
    D.skip({ shape: () => true });
    boards(D, take(D, (b, m) => m === "planks" && Math.abs(b[5] - y) < 0.01 && b[5] - b[4] < 0.25), "#8f7450");
    [[-14, -10], [0, -14], [14, -10], [-10, 8], [10, 8]].forEach(([x, z], i) => {
      lamp(D, x + 3.6, y + 2.4, z + 3.6, "#ffcf7a"), D.tube("wood", "#7a5a3e", [[x + 3.6, 0, z + 3.75], [x + 3.62, y + 2.7, z + 3.75]], 0.07, { sides: 8 }), D.tube("wood", "#7a5a3e", [[x + 3.62, y + 2.6, z + 3.75], [x + 3.6, y + 2.55, z + 3.5]], 0.03);
      for (const a of [-3.7, 3.7]) for (const b of [-3.7, 3.7]) D.tube("wood", "#4a3524", [[x + a, 1, z + b], [x + a * 0.4, 2.8, z + b]], 0.07), D.turn("metal", "#6b4a34", [x + a, 2.62, z + b], [[0.24, 0], [0.24, 0.1], [0, 0.1]], { seg: 10 });
      surf(D, "net", "#7d8f8a", (u, v) => [x - 2.4 + u * 4.8, y + 1.95 - v * 1.2 - 0.35 * Math.sin(u * PI) * v, z - 2.66 - 0.1 * v], 16, 8); // nets, drying
      for (let k = 0; k < 4; k++) D.ball("gloss", k % 2 ? "#e2602c" : PEARL, [x - 1.9 + k * 1.25, y + 0.68 - 0.3 * Math.sin((k + 0.5) / 4 * PI), z - 2.8], 0.13, { seg: 12 });
      D.tube("metal", "#4a5157", [[x + 1.4, y + 2.7, z - 1.4], [x + 1.4, y + 3.8, z - 1.4]], 0.11, { sides: 10 }), D.turn("metal", "#4a5157", [x + 1.4, y + 3.85, z - 1.4], [[0.24, 0], [0, 0.22]], { seg: 12 });
      barrels(D, [[x - 3.4, z + 3.3, y]], i % 2 ? "#4b6a78" : "#7a4a2a");
    });
    for (const [a, b] of [[[-10, -9], [-4, -9.0]], [[4, -9], [10, -9]], [[-9, -6], [-9, 4]], [[9, -6], [9, 4]], [[-6, 9], [6, 9]]]) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 3); for (let k = 0; k <= n; k++) { const t = k / n; D.turn("wood", "#7a5a3e", [a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t], [[0.1, 0], [0.09, y + 0.62], [0, y + 0.66]], { seg: 8 }); if (k) { const u = (k - 1) / n; rope(D, [a[0] + (b[0] - a[0]) * u, y + 0.55, a[1] + (b[1] - a[1]) * u], [a[0] + (b[0] - a[0]) * t, y + 0.55, a[1] + (b[1] - a[1]) * t], 0.14, 0.025); } } }
    for (let k = 0; k < (D.phone ? 30 : 90); k++) { const a = h1(k, 1) * TAU, d = 5 + h1(k, 2) * 26, x = Math.cos(a) * d, z = Math.sin(a) * d; for (let q = 0; q < 4; q++) { const l = 1 + h1(k, q + 5) * 0.9, b = q * 1.7 + k; D.tube("cloth", q % 2 ? "#7d8f4a" : "#65803a", [[x + Math.cos(b) * 0.08, 0, z + Math.sin(b) * 0.08], [x + Math.cos(b) * 0.2, l * 0.6, z + Math.sin(b) * 0.2], [x + Math.cos(b) * 0.42, l, z + Math.sin(b) * 0.42]], 0.018, { sides: 3, n: 4 }); } if (k % 2) D.turn("cloth", "#6b4526", [x, 1.35 + h1(k) * 0.4, z], [[0, 0], [0.05, 0.03], [0.05, 0.3], [0, 0.34]], { seg: 7 }), D.tube("cloth", "#7d8f4a", [[x, 0, z], [x, 1.4 + h1(k) * 0.4, z]], 0.012, { sides: 3 }); } // reeds
    for (const [x, z, a] of [[-3, -5, 0.5], [18, 4, 2]]) { const into = []; D.hull("wood", span(-1.9, 1.9, 0.2), (q) => { const k = Math.sqrt(Math.max(0.001, 1 - (q / 1.95) ** 2)), h = 0.55 + 0.25 * (q / 1.9) ** 2; return Array.from({ length: 14 }, (_, i) => { const t = (i / 13) * PI, o = i < 13 ? 1 : 1; return [Math.cos(t) * 0.62 * k * o, h - Math.sin(t) * (h - 0.04)]; }).concat(Array.from({ length: 12 }, (_, i) => { const t = PI - ((i + 0.5) / 12) * PI; return [Math.cos(t) * 0.55 * k, h - Math.sin(t) * (h - 0.12)]; })); }, { into, color: (q, h) => (h > 0.5 ? "#c79a4a" : "#3f6a70") }); for (const e of [-0.7, 0.6]) D.box("wood", "#a9834f", [e, 0.42, 0], [0.26, 0.05, 1.02], { into, r: 0.015 }); const M = new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z); for (const [f, g] of into) D.parts.push([f, g.applyMatrix4(M)]); } // rowboats
  },
  vault(D) {
    D.skip({ shape: () => true });
    const rocketShape = [[0, 3.6], [1.5, 0.4, 1.4, 2.2], [1.05, -1.7, 1.5, -0.8], [2.1, -3.1], [0.7, -2.5], [-0.7, -2.5], [-2.1, -3.1], [-1.05, -1.7], [-1.5, 0.4, -1.5, -0.8], [0, 3.6, -1.4, 2.2]];
    D.turn("gold", "#f0bb3a", [0, 8.2, -17], [[0, -0.5], [6.7, -0.5], [6.85, -0.72], [7.9, -0.72], [8, -0.6], [8, 0.6], [7.9, 0.72], [6.85, 0.72], [6.7, 0.5], [0, 0.5]], { rot: [PI / 2, 0, 0], seg: 88, y0: -20 });
    for (let k = 0; k < 90; k++) { const a = (k / 90) * TAU; D.box("gold", "#d9a22c", [Math.cos(a) * 8.0, 8.2 + Math.sin(a) * 8.0, -17], [0.1, 0.22, 1.16], { rot: [0, 0, a], r: 0.03, seg: 1 }); }
    for (const s of [-1, 1]) { D.cut("gold", "#ffd76a", [0, 8.3, -17 + s * 0.6], rocketShape, 0.36, { bevel: 0.12, rot: [0, s > 0 ? 0 : PI, 0], curve: 14 }), D.turn("gold", "#d9a22c", [0, 9.1, -17 + s * 0.78], [[0.62, 0], [0.62, 0.1], [0.44, 0.16], [0.4, 0.06], [0, 0.06]], { rot: [s * PI / 2, 0, 0], seg: 24 }); for (let k = 0; k < 28; k++) { const a = (k / 28) * TAU; D.ball("gold", "#ffd76a", [Math.cos(a) * 6.15, 8.2 + Math.sin(a) * 6.15, -17 + s * 0.52], [0.17, 0.17, 0.1], { seg: 10 }); } }
    for (const s of [-1, 1]) D.box("stone", "#a9a59b", [s * 4.6, 0.7, -17], [2.4, 1.5, 3], { r: 0.1 });
    // the door: its frame, its slab swung open on the hinge, bolts and a wheel
    D.turn("metal", "#b9c0c7", [0, 1.6, 6.3], [[1.95, 0], [2.75, 0], [2.8, 0.1], [2.75, 0.5], [2.1, 0.62], [1.98, 0.5]], { rot: [PI / 2, 0, 0], seg: 56, y0: -6 });
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; D.ball("metal", "#7f868d", [Math.cos(a) * 2.48, 1.6 + Math.sin(a) * 2.48, 6.86], 0.11, { seg: 10 }); }
    { const into = [], o = { into, y0: -6 };
      D.turn("metal", "#c9cfd6", [0, 0, 0], [[0, -0.3], [1.72, -0.3], [1.78, -0.1], [2.05, -0.05], [2.12, 0.05], [2.12, 0.32], [2, 0.42], [1.5, 0.42], [1.42, 0.34], [0, 0.34]], { ...o, seg: 52 });
      for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; D.turn("metal", "#e8ecef", [Math.cos(a) * 1.7, -0.12, Math.sin(a) * 1.7], [[0.1, 0], [0.1, 0.48], [0, 0.5]], { ...o, rot: [0, -a, -PI / 2], seg: 12 }); }
      D.put("gold", GOLD, new THREE.TorusGeometry(0.72, 0.075, 10, 36).rotateX(PI / 2), [0, 0.72, 0], null, o); for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; D.tube("gold", GOLD, [[0, 0.68, 0], [Math.cos(a) * 0.92, 0.74, Math.sin(a) * 0.92]], 0.05, { ...o, sides: 8 }), D.ball("gold", GOLD, [Math.cos(a) * 0.94, 0.74, Math.sin(a) * 0.94], 0.095, { ...o, seg: 12 }); } D.turn("metal", "#7f868d", [0, 0.3, 0], [[0.34, 0], [0.3, 0.2], [0.18, 0.44], [0, 0.46]], { ...o, seg: 20 });
      const M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(PI / 2, 0, 0)).premultiply(new THREE.Matrix4().makeRotationY(0.5)).setPosition(4.35, 1.95, 7.35); for (const [f, g] of into) D.parts.push([f, g.applyMatrix4(M)]); }
    for (const h of [0.9, 2.8]) D.box("metal", "#7f868d", [2.72, h, 6.95], [0.7, 0.36, 0.4], { r: 0.08 });
    for (const b of take(D, (b, m) => m === "gold")) { const [x, z] = cxz(b); for (let r = 0; r < 5; r++) for (let k = 0; k < 4; k++) for (let j = 0; j < 2; j++) { const lay = r % 2, q = h1(r * 9 + k, j + x); if (r === 4 && (k + j) % 3 === 0) continue; const w = lay ? 0.9 : 0.42, d = lay ? 0.24 : 0.48, px = lay ? -0.45 + j * 0.9 : -0.66 + k * 0.44, pz = lay ? -0.37 + k * 0.247 : -0.25 + j * 0.5; const g = softBox(w * 0.97, 0.185, d * 0.94, 0.03, 2), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const f = P.getY(i) > 0 ? 0.86 : 1; P.setX(i, P.getX(i) * f), P.setZ(i, P.getZ(i) * f); } g.computeVertexNormals(), D.put("gold", q > 0.5 ? "#f0bb3a" : "#e8ae2c", g, [x + px, 0.1 + r * 0.196, z + pz], [0, (q - 0.5) * 0.06, 0]); } }
    for (let k = 0; k < 90; k++) { const a = h1(k, 1) * TAU, d = Math.sqrt(h1(k, 2)) * 5; D.turn("gold", "#f0bb3a", [Math.cos(a) * d, 0.03 + h1(k, 3) * 0.05, Math.sin(a) * d], [[0, 0], [0.16, 0], [0.17, 0.02], [0.16, 0.04], [0, 0.04]], { seg: 14, rot: [(h1(k, 4) - 0.5) * 0.4, 0, (h1(k, 5) - 0.5) * 0.4] }); } // coins, loose
    D.sign([0, 3.72, 6.34], [6.4, 0.5], words("HODL SAFELY", { fg: GOLD }), {});
  },
  billboards(D) {
    D.skip({ shape: () => true });
    const art = [
      ["JUST SEND IT", "THE WHOLE POINT", "#0c1a10", LIME, "#137a35"], ["ZERO G COLA", "DRINK IT BEFORE IT FLOATS", "#07203a", "#8fe4ff", "#1c5f96"],
      ["SEND AIR", "ONE WAY, STRAIGHT UP", "#14240c", "#e9ffb0", "#4f8a1e"], ["ROCKET TACOS", "THEY LAUNCH AT NOON", "#3a1606", "#ffcf5a", "#c2501a"],
    ];
    [[-16, -14, -1], [16, -14, -1], [-16, 14, 1], [16, 14, 1]].forEach(([x, z, f], i) => {
      const [t, sub, bg, fg, hi] = art[i], ry = f > 0 ? 0 : PI;
      D.sign([x, 9.15, z + f * 0.23], [11.6, 5.3], (g, w, h) => {
        const s = g.createLinearGradient(0, 0, w, h); s.addColorStop(0, bg), s.addColorStop(1, hi), (g.fillStyle = s), g.fillRect(0, 0, w, h);
        for (let k = 0; k < 22; k++) { g.save(), g.translate(w * 0.82, h * 0.42), g.rotate((k / 22) * TAU), (g.fillStyle = k % 2 ? "rgba(255,255,255,.07)" : "rgba(0,0,0,.08)"), g.beginPath(), g.moveTo(0, 0), g.lineTo(w, -w * 0.14), g.lineTo(w, w * 0.14), g.fill(), g.restore(); }
        g.save(), g.translate(w * 0.83, h * 0.4), g.rotate(0.5), (g.fillStyle = "#ffb52e"), g.beginPath(), g.moveTo(-h * 0.08, h * 0.2), g.quadraticCurveTo(0, h * 0.6, h * 0.08, h * 0.2), g.fill(), (g.fillStyle = fg), g.beginPath(), g.moveTo(0, -h * 0.32), g.quadraticCurveTo(h * 0.18, -h * 0.05, h * 0.1, h * 0.22), g.lineTo(-h * 0.1, h * 0.22), g.quadraticCurveTo(-h * 0.18, -h * 0.05, 0, -h * 0.32), g.fill(), (g.fillStyle = bg), g.beginPath(), g.arc(0, -h * 0.04, h * 0.05, 0, 7), g.fill(), g.restore();
        (g.fillStyle = fg), (g.textAlign = "left"), (g.textBaseline = "middle"), (g.font = `italic 900 ${h * 0.27}px system-ui, sans-serif`), g.fillText(t, w * 0.05, h * 0.42, w * 0.64), (g.fillStyle = "#fff"), (g.font = `800 ${h * 0.1}px system-ui, sans-serif`), g.fillText(sub, w * 0.053, h * 0.7, w * 0.64);
      }, { rot: [0, ry, 0], glow: 1.1, px: 1024 });
      D.tube("glow", fg, [[x - 5.9, 6.42, z + f * 0.3], [x + 5.9, 6.42, z + f * 0.3], [x + 5.9, 11.88, z + f * 0.3], [x - 5.9, 11.88, z + f * 0.3], [x - 5.9, 6.42, z + f * 0.3]], 0.045, { straight: true, n: 4, sides: 8 });
      for (const s of [-4.5, 4.5]) D.lattice("#4a5157", [x + s, 0, z], [x + s, 6.1, z], 0.62, { bay: 1 }), D.box("matte", "#8f8c86", [x + s, 0.16, z], [1.3, 0.4, 1.3], { r: 0.05 });
      for (let k = -5; k < 5; k++) D.tube("painted", "#4a5157", [[x + k * 1.18, 6.35, z - f * 0.24], [x + (k + 1) * 1.18, 11.9, z - f * 0.24]], 0.04, { sides: 5 }), D.tube("painted", "#4a5157", [[x + (k + 1) * 1.18, 6.35, z - f * 0.24], [x + k * 1.18, 11.9, z - f * 0.24]], 0.04, { sides: 5 });
      for (const s of [-4, 0, 4]) D.tube("painted", DARK, [[x + s, 12, z], [x + s, 12.5, z + f * 0.7], [x + s, 12.35, z + f * 1.3]], 0.035), D.turn("painted", DARK, [x + s, 12.2, z + f * 1.32], [[0.26, 0], [0.2, 0.12], [0.06, 0.2], [0, 0.2]], { seg: 14 }), D.ball("glow", "#fff3d6", [x + s, 12.19, z + f * 1.32], [0.18, 0.05, 0.18], { seg: 10 });
    });
  },
};
