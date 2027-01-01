// What Send Royale's places and the Arenas are built of (UNIVERSE.md §4 "One look for every core game"). Their layouts are
// boxes and posts (arenas/kit.js), and those stay the walls you hit, on the page and on the match server; this draws them
// as made things: every open edge eased and worn, a wall in one piece where two boxes meet, rain down its face, dirt at its
// foot, so nothing reads as a box out of a program.
//
//   solidParts(boxes, { skip })      [x0, z0, x1, z1, y0, y1, material][] → Map(material → geometry)
//   postParts(posts, { phone })      [x, z, r, y0, y1, material][] → Map(material → geometry[])
//   turned(profile, seg)             a shape turned on a lathe: [[radius, height], …], its corners kept sharp
//   softBox(w, h, d, r, seg)         a box with eased edges: 24 corners when seg < 3 (small things), rounded over from 3
//   stone(r, { seed, flat })         a loose stone
//   rockBox(box, { seed, rough })    a box as living rock: its top still level to stand on
//   weathered(material, kind)        the wear, on any standard material whose geometry carries aFace
//   finish(name)                     the drawn finishes ("gloss" "matte" "metal" "cloth" "glass" "glow"): colors by vertex
//   faced(geometry, { y0, y1 })      gives a geometry of your own its aFace
// aFace: how much of an edge it is (0 … 1), meters up from its foot, meters down from its top.
import * as THREE from "three";
import { fairDice, NOISE, scan } from "../../engine/land.js";
import { SIDE, thrown } from "../../engine/thrown.js";
import { standalone } from "../../vr/see.js";
import { softBox as roundBox } from "../../skiing/dressing.js";
import { fbm } from "../nature.js";
import { MATS } from "./arenas/kit.js";
import { TEX } from "./arena-tex.js";

const scaleOf = (m) => TEX[MATS[m]]?.m ?? 2;
/** How far each material's edges are eased (m). */
const EASE = { concrete: 0.03, plaster: 0.025, white: 0.03, sandstone: 0.07, stone: 0.06, brick: 0.02, marble: 0.03, wood: 0.02, darkwood: 0.025, planks: 0.015, crate: 0.025, dirt: 0.12, rubber: 0.05, paint: 0.05, gold: 0.03, black: 0.035, glass: 0.004, snow: 0.14, moss: 0.1, carpet: 0.02 };

export function solidParts(boxes, { skip = () => false } = {}) {
  const out = new Map(), E = 0.012;
  const near = boxes.map((b, i) => boxes.filter((c, j) => j !== i && MATS[c[6]] !== "none" && c[0] <= b[2] + E && c[2] >= b[0] - E && c[1] <= b[3] + E && c[3] >= b[1] - E && c[4] <= b[5] + E && c[5] >= b[4] - E));
  boxes.forEach((b, bi) => {
    const mat = b[6];
    if (MATS[mat] === "none" || skip(b, bi)) return;
    if (!out.has(mat)) out.set(mat, { P: [], N: [], U: [], F: [], I: [] });
    const O = out.get(mat), S = scaleOf(mat), lo = [b[0], b[4], b[1]], hi = [b[2], b[5], b[3]], at = (a, s) => (s < 0 ? lo[a] : hi[a]);
    const full = (p) => near[bi].some((c) => p[0] > c[0] && p[0] < c[2] && p[1] > c[4] && p[1] < c[5] && p[2] > c[1] && p[2] < c[3]);
    const ease = Math.min(EASE[MATS[mat]] ?? 0.02, 0.22 * Math.min(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]));
    // an edge is eased where nothing stands against it: axis a runs along it, sb and sc the sides it lies between
    const edge = (a, sb, sc) => {
      const bx = (a + 1) % 3, cx = (a + 2) % 3;
      if ((bx === 1 && sb < 0 && lo[1] < 0.02) || (cx === 1 && sc < 0 && lo[1] < 0.02)) return 0; // (its foot in the ground)
      let open = 0;
      for (const k of [0.12, 0.5, 0.88]) {
        const p = [0, 0, 0], q = [0, 0, 0], r = [0, 0, 0], v = lo[a] + (hi[a] - lo[a]) * k;
        p[a] = q[a] = r[a] = v, (p[bx] = at(bx, sb) + sb * E), (p[cx] = at(cx, sc) - sc * E), (q[bx] = at(bx, sb) - sb * E), (q[cx] = at(cx, sc) + sc * E), (r[bx] = at(bx, sb) + sb * E), (r[cx] = at(cx, sc) + sc * E);
        if (!full(p) && !full(q) && !full(r)) open++;
      }
      return open === 3 ? ease : 0;
    };
    const cut = [0, 1, 2].map((a) => [[edge(a, -1, -1), edge(a, -1, 1)], [edge(a, 1, -1), edge(a, 1, 1)]]), of = (a, sb, sc) => cut[a][sb > 0 ? 1 : 0][sc > 0 ? 1 : 0];
    // where face f (an axis, its side) meets a corner: pulled in from each neighbor by the ease of the edge they share
    const corner = (f, s) => {
      const p = [at(0, s[0]), at(1, s[1]), at(2, s[2])];
      for (const g of [0, 1, 2]) if (g !== f) { const a = 3 - f - g, bx = (a + 1) % 3, cx = (a + 2) % 3; p[g] -= s[g] * of(a, s[bx], s[cx]); }
      return p;
    };
    const vert = (p, f, side, e) => {
      const n = [0, 0, 0];
      n[f] = side;
      O.P.push(...p), O.N.push(...n), O.U.push((f === 0 ? p[2] : p[0]) / S, (f === 1 ? p[2] : p[1]) / S), O.F.push(e, p[1] - lo[1], hi[1] - p[1]);
      return O.P.length / 3 - 1;
    };
    const tri = (i, j, k, n) => {
      const A = O.P, ux = A[j * 3] - A[i * 3], uy = A[j * 3 + 1] - A[i * 3 + 1], uz = A[j * 3 + 2] - A[i * 3 + 2], vx = A[k * 3] - A[i * 3], vy = A[k * 3 + 1] - A[i * 3 + 1], vz = A[k * 3 + 2] - A[i * 3 + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * cx + cy * cy + cz * cz < 1e-12) return;
      cx * n[0] + cy * n[1] + cz * n[2] > 0 ? O.I.push(i, j, k) : O.I.push(i, k, j);
    };
    for (let f = 0; f < 3; f++) for (const side of [-1, 1]) {
      if (f === 1 && side < 0 && lo[1] < 0.02) continue; // (its underside on the ground)
      const u = (f + 1) % 3, v = (f + 2) % 3, n = [0, 0, 0];
      n[f] = side;
      // hidden: one neighbor lies against the whole of it
      const x = at(f, side) + side * E, hid = near[bi].some((c) => { const l = [c[0], c[4], c[1]], h = [c[2], c[5], c[3]]; return MATS[c[6]] !== "glass" && l[f] < x && h[f] > x && l[u] <= lo[u] + E && h[u] >= hi[u] - E && l[v] <= lo[v] + E && h[v] >= hi[v] - E; });
      if (hid) continue;
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const s = [0, 0, 0]; (s[f] = side), (s[u] = i), (s[v] = j); return vert(corner(f, s), f, side, 0); });
      tri(q[0], q[1], q[2], n), tri(q[0], q[2], q[3], n);
    }
    for (let a = 0; a < 3; a++) for (const sb of [-1, 1]) for (const sc of [-1, 1]) {
      if (!of(a, sb, sc)) continue;
      const bx = (a + 1) % 3, cx = (a + 2) % 3, n = [0, 0, 0], q = [];
      (n[bx] = sb), (n[cx] = sc);
      for (const [f, e] of [[bx, -1], [bx, 1], [cx, 1], [cx, -1]]) { const s = [0, 0, 0]; (s[a] = e), (s[bx] = sb), (s[cx] = sc); q.push(vert(corner(f, s), f, f === bx ? sb : sc, 1)); }
      tri(q[0], q[1], q[2], n), tri(q[0], q[2], q[3], n);
    }
    if (ease) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const s = [sx, sy, sz];
      if (!of(0, sy, sz) && !of(1, sz, sx) && !of(2, sx, sy)) continue;
      const q = [0, 1, 2].map((f) => vert(corner(f, s), f, s[f], 1));
      tri(q[0], q[1], q[2], s);
    }
  });
  for (const [k, o] of out) out.set(k, geometry(o));
  return out;
}
function geometry({ P, N, U, F, C, I }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setAttribute("aFace", new THREE.Float32BufferAttribute(F, 3));
  if (C) g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  return g;
}

/** Turned on a lathe: the profile goes up the outside ([radius, height]); it runs smooth, but for corners over 35°. */
export function turned(profile, seg = 24, { scale = 1, arc = Math.PI * 2, from = 0 } = {}) {
  const O = { P: [], N: [], U: [], F: [], I: [] }, n = profile.length, ys = profile.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), dirs = [];
  for (let k = 0; k < n - 1; k++) { const dr = profile[k + 1][0] - profile[k][0], dy = profile[k + 1][1] - profile[k][1], l = Math.hypot(dr, dy) || 1; dirs.push([dy / l, -dr / l]); }
  const rows = []; // [radius, height, normal out, normal up, run, edge]
  let run = 0;
  for (let k = 0; k < n - 1; k++) {
    const mix = (a, b) => { if (!a || !b || a[0] * b[0] + a[1] * b[1] < 0.82) return null; const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; };
    const len = Math.hypot(profile[k + 1][0] - profile[k][0], profile[k + 1][1] - profile[k][1]), a = mix(dirs[k - 1], dirs[k]) ?? dirs[k], b = mix(dirs[k], dirs[k + 1]) ?? dirs[k];
    rows.push([...profile[k], ...a, run], [...profile[k + 1], ...b, (run += len)]);
  }
  const big = Math.max(...profile.map((p) => p[0]));
  for (const [r, y, nr, ny, v] of rows) for (let i = 0; i <= seg; i++) {
    const t = from + (i / seg) * arc, c = Math.cos(t), s = Math.sin(t);
    O.P.push(r * c, y, r * s), O.N.push(nr * c, ny, nr * s), O.U.push((t * big) / scale, v / scale), O.F.push(0, y - y0, y1 - y);
  }
  for (let k = 0; k < rows.length; k += 2) for (let i = 0; i < seg; i++) {
    const a = k * (seg + 1) + i, b = a + 1, d = a + seg + 1, e = d + 1;
    if (rows[k + 1][0] > 1e-5) O.I.push(a, d, e);
    if (rows[k][0] > 1e-5) O.I.push(a, e, b);
  }
  return geometry(O);
}
export function postParts(posts, { phone = false, skip = () => false } = {}) {
  const out = new Map();
  for (const p of posts) {
    const [x, z, r, y0, y1, m] = p;
    if (MATS[m] === "none" || skip(p)) continue;
    const e = Math.min(0.04, r * 0.2), g = turned([[0, y0], [r - e, y0], [r, y0 + e], [r, y1 - e], [r - e, y1], [0, y1]], phone ? 10 : Math.round(Math.min(40, 12 + r * 14)), { scale: scaleOf(m) }).translate(x, 0, z);
    (out.get(m) ?? out.set(m, []).get(m)).push(g);
  }
  return out;
}

/** A box, its edges eased: from three segments up a round-over; under that one cut whose shading runs from face to face. */
export function softBox(w, h, d, r = 0.03, seg = 1) {
  if (seg > 2) return roundBox(w, h, d, r, seg);
  const O = { P: [], N: [], U: [], F: [], I: [] }, H = [w / 2, h / 2, d / 2], at = (f, s) => { const k = (f * 4 + (s[0] > 0 ? 1 : 0) * (f === 0 ? 0 : 1) + (s[1] > 0 ? 1 : 0) * (f === 0 ? 1 : f === 1 ? 0 : 2) + (s[2] > 0 ? 1 : 0) * (f === 2 ? 0 : 2)) + (s[f] > 0 ? 12 : 0); return k; };
  for (const side of [-1, 1]) for (let f = 0; f < 3; f++) for (let k = 0; k < 4; k++) {
    const u = f === 0 ? 1 : 0, v = f === 2 ? 1 : 2, s = [0, 0, 0], p = [0, 0, 0], n = [0, 0, 0];
    (s[f] = side), (s[u] = k & 1 ? 1 : -1), (s[v] = k & 2 ? 1 : -1), (n[f] = side);
    for (let a = 0; a < 3; a++) p[a] = s[a] * (a === f ? H[a] : H[a] - r);
    O.P.push(...p), O.N.push(...n), O.U.push(p[u], p[v]), O.F.push(0, p[1] + H[1], H[1] - p[1]);
  }
  const tri = (i, j, k, n) => { const A = O.P, a = [0, 1, 2].map((q) => A[j * 3 + q] - A[i * 3 + q]), b = [0, 1, 2].map((q) => A[k * 3 + q] - A[i * 3 + q]); (a[1] * b[2] - a[2] * b[1]) * n[0] + (a[2] * b[0] - a[0] * b[2]) * n[1] + (a[0] * b[1] - a[1] * b[0]) * n[2] > 0 ? O.I.push(i, j, k) : O.I.push(i, k, j); };
  for (const side of [-1, 1]) for (let f = 0; f < 3; f++) { const b = f * 4 + (side > 0 ? 12 : 0), n = [0, 0, 0]; (n[f] = side), tri(b, b + 1, b + 3, n), tri(b, b + 3, b + 2, n); }
  for (let a = 0; a < 3; a++) for (const sb of [-1, 1]) for (const sc of [-1, 1]) {
    const b = a === 0 ? 1 : 0, c = a === 2 ? 1 : 2, n = [0, 0, 0], q = [[b, -1], [b, 1], [c, 1], [c, -1]].map(([f, e]) => { const s = [0, 0, 0]; return (s[a] = e), (s[b] = sb), (s[c] = sc), at(f, s); });
    (n[b] = sb), (n[c] = sc), tri(q[0], q[1], q[2], n), tri(q[0], q[2], q[3], n);
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(at(0, [x, y, z]), at(1, [x, y, z]), at(2, [x, y, z]), [x, y, z]);
  return geometry(O);
}
/** A loose stone, about r across its half. */
export function stone(r, { seed = 1, flat = 0.7, detail = 2 } = {}) {
  const g = new THREE.IcosahedronGeometry(1, detail), P = g.attributes.position, seen = new Map(), pos = [], I = [];
  for (let i = 0; i < P.count; i++) {
    const [x, y, z] = [P.getX(i), P.getY(i), P.getZ(i)], k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    if (!seen.has(k)) { seen.set(k, pos.length / 3); let f = 0.72 + 0.62 * fbm(x * 0.9 + seed * 3.1, y * 0.9, z * 0.9, seed, 3); for (let c = 0; c < 6; c++) { const a = seed * 2.3 + c * 2.4, u = Math.sin(seed * 5.1 + c * 1.7) * 0.8, q = Math.sqrt(1 - u * u), d = x * q * Math.cos(a) + y * u + z * q * Math.sin(a); if (d * f > 0.74) f = 0.74 / d; } pos.push(x * f * r, y * f * r * flat, z * f * r); } // (broken flat on six sides)
    I.push(seen.get(k));
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), o.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)), o.setIndex(I), o.computeVertexNormals();
  return faced(o, { y0: -r * flat });
}

/** A box as rock: its faces broken and rounded, its top level enough to stand on. `lean`: how far its foot spreads. */
export function rockBox([x0, z0, x1, z1, y0, y1], { seed = 1, rough = 0.32, step = 0.55, lean = 0.25, scale = 2.5, sink = 0.5 } = {}) {
  const w = x1 - x0, d = z1 - z0, h = y1 - y0 + sink, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, yb = y0 - sink, n = (l) => Math.max(2, Math.min(26, Math.round(l / step)));
  const g = new THREE.BoxGeometry(w, h, d, n(w), n(h), n(d)), P = g.attributes.position, idx = g.index, seen = new Map(), to = new Int32Array(P.count), pos = [];
  for (let i = 0; i < P.count; i++) { // (its faces share their edges, so it's one skin)
    const k = `${P.getX(i).toFixed(3)},${P.getY(i).toFixed(3)},${P.getZ(i).toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, pos.length / 3), pos.push(P.getX(i), P.getY(i), P.getZ(i));
    to[i] = seen.get(k);
  }
  const round = Math.min(w, d) * 0.16;
  for (let i = 0; i < pos.length; i += 3) {
    let [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
    const ux = Math.max(0, Math.abs(x) - (w / 2 - round)) / round, uz = Math.max(0, Math.abs(z) - (d / 2 - round)) / round, r = Math.hypot(ux, uz), up = Math.min(1, Math.max(0, (y + h / 2) / h)), top = up > 0.999;
    if (r > 1) (x -= Math.sign(x) * ux * round * (1 - 1 / r)), (z -= Math.sign(z) * uz * round * (1 - 1 / r)); // (its corners rounded off)
    const wx = x + cx, wy = y + yb + h / 2, wz = z + cz, side = Math.max(ux, uz) > 0.02 || Math.abs(x) > w / 2 - 0.02 || Math.abs(z) > d / 2 - 0.02 ? 1 : 0, l = Math.hypot(x / w, z / d) || 1;
    const f = fbm(wx * 0.55, wy * 0.8, wz * 0.55, seed, 4) - 0.5, bed = Math.abs(((wy * 0.9 + f * 1.4) % 1) - 0.5) - 0.25; // (it breaks along its beds)
    const out = side * ((f * 2 * rough + bed * rough * 0.9) * (top ? 0.4 : 1) + lean * (1 - up) ** 1.5 * Math.min(2.4, h)) - (top ? 0.07 : 0);
    pos[i] = x + (x / w / l) * out * 1.3 + cx, pos[i + 2] = z + (z / d / l) * out * 1.3 + cz;
    pos[i + 1] = wy + (top ? (fbm(wx * 0.9, 0, wz * 0.9, seed + 3, 3) - 0.62) * 0.16 - 0.1 * side * Math.min(1, r) : side * f * rough * 0.8);
  }
  const o = new THREE.BufferGeometry(), F = new Float32Array(pos.length), U = new Float32Array((pos.length / 3) * 2);
  o.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), o.setIndex([...idx.array].map((i) => to[i])), o.computeVertexNormals();
  for (let i = 0; i < pos.length / 3; i++) (F[i * 3 + 1] = pos[i * 3 + 1] - y0), (F[i * 3 + 2] = Math.max(0, y1 - pos[i * 3 + 1])), (U[i * 2] = pos[i * 3] / scale), (U[i * 2 + 1] = pos[i * 3 + 2] / scale);
  o.setAttribute("aFace", new THREE.BufferAttribute(F, 3)), o.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  return o;
}
/** Its aFace for a geometry made elsewhere: up from y0 (its foot), down from y1. */
export function faced(g, { y0 = 0, y1 = null } = {}) {
  const P = g.attributes.position, F = new Float32Array(P.count * 3), top = y1 ?? (g.computeBoundingBox(), g.boundingBox.max.y);
  for (let i = 0; i < P.count; i++) (F[i * 3 + 1] = Math.max(0, P.getY(i) - y0)), (F[i * 3 + 2] = Math.max(0, top - P.getY(i)));
  g.setAttribute("aFace", new THREE.BufferAttribute(F, 3));
  return g;
}

/* ---------- the wear ---------- */
// how each kind ages: what shows at a worn edge (color, how much, how shiny), how much rain marks it, how much dirt it takes
const AGE = {
  mineral: { edge: [0.92, 0.9, 0.86], worn: 0.34, bare: 0, rain: 0.34, dirt: 0.6 },
  stone: { edge: [0.86, 0.82, 0.74], worn: 0.3, bare: 0, rain: 0.3, dirt: 0.55 },
  rock: { edge: [0.7, 0.68, 0.64], worn: 0, bare: 0, rain: 0.25, dirt: 0.5 },
  wood: { edge: [0.74, 0.62, 0.46], worn: 0.42, bare: 0, rain: 0.2, dirt: 0.5 },
  painted: { edge: [0.42, 0.4, 0.38], worn: 0.75, bare: 0.8, rain: 0.26, dirt: 0.5 },
  metal: { edge: [0.86, 0.87, 0.88], worn: 0.5, bare: 1, rain: 0.22, dirt: 0.45 },
  soft: { edge: [0.8, 0.78, 0.74], worn: 0.1, bare: 0, rain: 0.15, dirt: 0.5 },
  toy: { edge: [1, 1, 1], worn: 0.05, bare: 0, rain: 0.1, dirt: 0.3 },
};
const KIND = {
  concrete: "mineral", plaster: "mineral", white: "mineral", ochre: "mineral", brick: "stone", sandstone: "stone", stone: "stone", cobble: "stone", marble: "toy", tile: "toy", office: "mineral", ice: "toy", terracotta: "stone",
  wood: "wood", darkwood: "wood", planks: "wood", crate: "wood", steel: "metal", rust: "metal", gold: "toy", copper: "toy", red: "painted", blue: "painted", green: "painted", yellow: "painted", orange: "painted", paint: "painted", black: "painted",
  sandbag: "soft", carpet: "soft", rubber: "soft", dirt: "rock", sand: "soft", snow: "soft", gravel: "rock", moss: "rock", grass: "rock",
};
export const kindOf = (name) => KIND[name] ?? "mineral";
// the drawn finishes' grain: a scan's light and dark over their own color [file, meters it covers, how much]
const GRAIN = { wood: ["Wood099", 1.5, 0.95], rock: ["Rock064", 2.6, 0.9], stone: ["Concrete034", 2.2, 0.9], matte: ["Concrete034", 2.6, 0.7], metal: ["Metal027", 1.6, 0.7], sheet: ["Metal027", 1.6, 0.7], painted: ["Metal027", 1.8, 0.5], cloth: ["Carpet016", 0.7, 0.4] };
// The same wear for a headset's own chip: from two looks at the picture of throws (engine/thrown.js), 50 m and 5 m wide, and
// a third, drawn out long, for a wall's rain and a tree's bark. (at: how fine a copy of it a dot can show, so it never shimmers)
const at = (p, wide, k = 1) => `textureLod(uNz, (${p}) / ${wide}.0, fine0 + ${Math.log2((SIDE * k) / wide).toFixed(3)})`;
const SHORT = (kind) => /* glsl */ `
        vec3 an = abs(normalize(vAn)); float px = max(length(dFdx(vAt)), length(dFdy(vAt))), wall = 1.0 - smoothstep(0.5, 0.8, an.y), fine0 = log2(max(px, 1e-5));
        vec2 f = an.y > 0.66 ? vAt.xz : vec2(an.x > an.z + 0.05 ? vAt.z : vAt.x, vAt.y), g = f + dot(floor(vAt * 0.11 + 0.5), vec3(3.1, 0.0, 7.7));
        vec4 broad = ${at("g", 50)}, close = ${at("TURN * g", 5)};
        float big = broad.g, fine = close.b, k = 1.0 - smoothstep(0.012, 0.12, px), kf = 1.0 - smoothstep(0.0035, 0.015, px), edge = max(vAge.x, 0.0), rain = 0.0;
        aHigh = 0.5; aRough = 0.0;
        diffuseColor.rgb *= ${kind === "metal" || kind === "painted" || kind === "toy" ? "0.94 + 0.12 * big" : "0.84 + 0.32 * big"};
        if (wall > 0.01 && vAge.z < 7.0) { rain = wall * smoothstep(0.5, 0.86, ${at("vec2(g.x * 3.1, g.y * 0.16)", 36, 3.1)}.b) * exp(-vAge.z * 0.55) * uAge.z; diffuseColor.rgb *= 1.0 - rain; }
        aDirt = uAge.w * (exp(-vAge.y * mix(5.5, 1.7, big)) * (0.55 + 0.75 * fine) * wall + (1.0 - wall) * 0.32 * smoothstep(0.52, 0.8, big));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.44, 0.38, 0.31) + vec3(0.012, 0.009, 0.006), clamp(aDirt, 0.0, 0.85));
        float chip = mix(0.5, close.g * 0.62 + fine * 0.38, kf), e = smoothstep(0.5, 1.0, edge * (0.5 + 0.8 * chip) + 0.1 * big) * uAge.x * (0.35 + 0.65 * smoothstep(0.3, 0.62, broad.a)); aBare = e * uAge.y;
        diffuseColor.rgb = mix(diffuseColor.rgb, uEdge * (0.72 + 0.4 * chip), e);
        aRough = 0.12 * (fine - 0.5) * k + 0.2 * rain + 0.35 * aDirt;
        ${kind === "rock" ? "float rk = 1.0 - abs(2.0 * mix(broad.a, broad.b, 0.4) - 1.0); aHigh = rk * 0.55 + close.g * 0.15 + 0.15; diffuseColor.rgb *= 0.72 + 0.5 * aHigh;" : ""}
        ${kind === "bark" ? `vec4 bk = ${at("vec2(f.x * 5.2, vAt.y * 0.75)", 58, 5.2)}; float br = 1.0 - abs(2.0 * bk.a - 1.0); aHigh = smoothstep(0.25, 0.85, br) * 0.75 + bk.b * 0.3; diffuseColor.rgb *= mix(1.0, 0.42 + 0.72 * aHigh, smoothstep(0.3, 0.05, px)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.17, 0.06), smoothstep(0.62, 0.85, big) * 0.45 * exp(-vAge.y * 0.35));` : ""}`;
/** The kinds with no shine to speak of (vr/lite.js: a headset's own chip lights them as plain matt things). */
const DULL = new Set(["mineral", "stone", "rock", "wood", "bark", "soft"]);

export function weathered(m, kind = "mineral", { low = false, tag = "", wear = 1, lite = standalone() } = {}) {
  const A = AGE[kind] ?? AGE.mineral, base = m.onBeforeCompile, G = low || lite ? null : GRAIN[tag];
  const U = { ...(G ? { uGrain: { value: scan(G[0]) } } : {}), uEdge: { value: new THREE.Vector3(...A.edge) }, uAge: { value: new THREE.Vector4(A.worn * (0.4 + 0.6 * wear), A.bare, A.rain * wear, A.dirt * wear) }, ...(lite ? { uNz: { value: thrown() } } : {}) };
  if (lite && DULL.has(kind) && m.roughness >= 0.72 && !(m.metalness > 0.05)) m.defines = { ...m.defines, MATT: "" };
  m.onBeforeCompile = (sh, r) => {
    base?.call(m, sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aFace; varying vec3 vAge, vAt, vAn;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvAge = aFace; vAt = position; vAn = normal;
      #ifdef USE_INSTANCING
        vAt = (instanceMatrix * vec4(position, 1.0)).xyz; vAn = mat3(instanceMatrix) * normal;
      #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vAge, vAt, vAn; uniform vec3 uEdge; uniform vec4 uAge; ${G ? "uniform sampler2D uGrain; " : ""}${lite ? "uniform sampler2D uNz; " : ""}float aBare, aDirt, aRough, aHigh;\n${fairDice(NOISE)}`)
      .replace("#include <color_fragment>", lite ? `#include <color_fragment>\n{${SHORT(kind)}\n}` : `#include <color_fragment>
      {
        vec3 an = abs(normalize(vAn)); float px = max(length(dFdx(vAt)), length(dFdy(vAt))), wall = 1.0 - smoothstep(0.5, 0.8, an.y);
        // (which way it faces, never a tie: an edge cut at 45° would pick anew at every pixel)
        vec2 f = an.y > 0.66 ? vAt.xz : vec2(an.x > an.z + 0.05 ? vAt.z : vAt.x, vAt.y), g = f + dot(floor(vAt * 0.11 + 0.5), vec3(3.1, 0.0, 7.7));
        float big = n21(g * 0.42) * 0.6 + n21(TURN * g * 1.3 + 7.0) * 0.4, fine = n21(g * 7.0) * 0.5 + n21(TURN * g * 19.0) * 0.5, k = 1.0 - smoothstep(0.012, 0.12, px), kf = 1.0 - smoothstep(0.0035, 0.015, px), edge = max(vAge.x, 0.0); // (kf: chips and grit, gone before they'd be a speckle)
        aHigh = 0.5; aRough = 0.0;
        diffuseColor.rgb *= ${kind === "metal" || kind === "painted" || kind === "toy" ? "0.94 + 0.12 * big" : "0.84 + 0.32 * big"};
        ${G ? `{ // its grain, along its length (aFace.x under 0: which way that is)
          float ax = floor(0.5 - vAge.x); vec2 u = f;
          ${tag === "wood" ? "if (ax > 0.5) { float along = ax < 1.5 ? vAt.x : ax < 2.5 ? vAt.y : vAt.z, over = ax < 1.5 ? (an.y > an.z + 0.05 ? vAt.z : vAt.y) : ax < 2.5 ? (an.x > an.z + 0.05 ? vAt.z : vAt.x) : (an.y > an.x + 0.05 ? vAt.x : vAt.y); u = vec2(over, along); }" : "if (ax > 0.5) u = f.yx;"}
          vec3 W = vec3(0.2126, 0.7152, 0.0722); float l = dot(texture2D(uGrain, u / ${G[1].toFixed(2)}).rgb, W), l0 = max(dot(textureLod(uGrain, u, 12.0).rgb, W), 0.02), rel = clamp(l / l0, 0.35, 1.9);
          diffuseColor.rgb *= mix(1.0, rel, ${G[2].toFixed(2)}); aHigh = 0.5 + 0.5 * (rel - 1.0); }` : ""}
        // rain, down from the top of a wall; dirt, up from its foot
        float run = smoothstep(0.5, 0.86, n21(vec2(g.x * 3.1, g.y * 0.16)) * 0.65 + n21(vec2(g.x * 9.0, g.y * 0.4 + 3.0)) * 0.35), rain = wall * run * exp(-vAge.z * 0.55) * uAge.z;
        diffuseColor.rgb *= 1.0 - rain;
        aDirt = uAge.w * (exp(-vAge.y * mix(5.5, 1.7, big)) * (0.55 + 0.75 * fine) * wall + (1.0 - wall) * 0.32 * smoothstep(0.52, 0.8, big));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.44, 0.38, 0.31) + vec3(0.012, 0.009, 0.006), clamp(aDirt, 0.0, 0.85));
        // its worn edges, chipped rather than ruled
        float chip = mix(0.5, n21(g * 6.0 + 11.0) * 0.62 + fine * 0.38, kf), e = smoothstep(0.5, 1.0, edge * (0.5 + 0.8 * chip) + 0.1 * big) * uAge.x * (0.35 + 0.65 * smoothstep(0.3, 0.62, n21(g * 1.1 + 5.0))); aBare = e * uAge.y; aHigh -= 0.3 * e * (1.0 - chip) * kf;
        diffuseColor.rgb = mix(diffuseColor.rgb, uEdge * (0.72 + 0.4 * chip), e);
        // scuffs and scratches, close to
        float sc = smoothstep(0.9, 0.99, n21(vec2(g.x * 2.0 + g.y * 5.0, g.y * 61.0))) * smoothstep(0.55, 0.7, big) * k; diffuseColor.rgb *= 1.0 - 0.12 * sc; aRough = 0.12 * (fine - 0.5) * k + 0.2 * rain + 0.35 * aDirt;
        ${kind === "rock" ? "float rk = 1.0 - abs(2.0 * n31(vAt * 1.1 + 2.0 * n31(vAt * 0.4)) - 1.0), rf = n31(vAt * 6.0); aHigh = rk * 0.55 + rf * 0.15 + 0.3 * aHigh; diffuseColor.rgb *= 0.72 + 0.5 * aHigh;" : ""}
        ${kind === "bark" ? "vec3 bq = vec3(vAt.x * 5.2, vAt.y * 0.75, vAt.z * 5.2) + 0.5 * n31(vAt * 1.7); float br = 1.0 - abs(2.0 * n31(bq) - 1.0), b2 = n31(bq * vec3(2.7, 4.2, 2.7)); aHigh = smoothstep(0.25, 0.85, br) * 0.75 + b2 * 0.3; diffuseColor.rgb *= mix(1.0, 0.42 + 0.72 * aHigh, smoothstep(0.3, 0.05, px)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.17, 0.06), smoothstep(0.62, 0.85, big) * 0.45 * exp(-vAge.y * 0.35));" : ""}
      }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(roughnessFactor + aRough, 0.34, aBare), 0.05, 1.0);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor * (1.0 - 0.7 * clamp(aDirt, 0.0, 1.0)), 0.9, aBare);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      { // (a model's odd strip whose normal lies along it, not out of it: the way it truly faces)
        vec3 gN = cross(dFdx(vViewPosition), dFdy(vViewPosition)); gN *= (dot(gN, vViewPosition) < 0.0 ? -1.0 : 1.0) / max(length(gN), 1e-14);
        normal = normalize(mix(gN, normal, smoothstep(0.12, 0.4, abs(dot(gN, normal)))));
      }${low ? "" : `\nnormal = bumped(normal, -vViewPosition, aHigh * ${kind === "rock" ? "0.16" : kind === "bark" ? "0.05" : "0.006"} * smoothstep(${kind === "rock" || kind === "bark" ? "0.6, 0.08" : "0.05, 0.004"}, length(vViewPosition) * 0.0014));`}`);
  };
  const key = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => `aged5:${lite ? "lite:" : ""}${kind}:${low}:${tag}:${m.name.startsWith("poi-") || m.name.startsWith("arena-") ? "" : key?.() ?? ""}`;
  return m;
}

/* ---------- the drawn finishes (colors by vertex) ---------- */
const FINISH = {
  gloss: ["toy", { roughness: 0.28, metalness: 0.02 }],
  painted: ["painted", { roughness: 0.42, metalness: 0.25 }],
  stone: ["stone", { roughness: 0.9, metalness: 0 }],
  matte: ["mineral", { roughness: 0.86, metalness: 0 }],
  wood: ["wood", { roughness: 0.82, metalness: 0 }],
  bark: ["bark", { roughness: 0.95, metalness: 0 }],
  metal: ["metal", { roughness: 0.36, metalness: 0.92 }],
  gold: ["toy", { roughness: 0.24, metalness: 1 }],
  rubber: ["soft", { roughness: 0.92, metalness: 0 }],
  cloth: ["soft", { roughness: 0.94, metalness: 0, side: THREE.DoubleSide }],
  rock: ["rock", { roughness: 0.94, metalness: 0 }],
};
export function finish(name, { low = false, wear = 1 } = {}) {
  if (name === "glass") return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.15, transparent: true, opacity: 0.32, depthWrite: false, envMapIntensity: 1.5, name: "poi-glass" });
  if (name === "pane") return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.55, envMapIntensity: 1.3, name: "poi-pane" }); // (dark glass you can't see through)
  if (name === "glow") return new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, name: "poi-glow" });
  if (name === "beam") return new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, name: "poi-beam" });
  const [kind, o] = FINISH[name] ?? FINISH.matte;
  return weathered(new THREE.MeshStandardMaterial({ vertexColors: true, name: `poi-${name}`, ...o }), kind, { low, tag: name, wear });
}
