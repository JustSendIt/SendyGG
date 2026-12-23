// What the Sendlands' rooms are made of (rooms-3d.js): the same puts as the land's batch (realm/citadel/kit.js), but each
// piece comes out as a made thing: its edges cut, its round parts round, its boards sawn, its stone veined, its brass
// brushed and its cloth woven, and the room lit by its own lamps and by the sun through its high windows.
//
//   const b = new RoomBatch()    at(), put(), raw(), geometry(kind), flush(group, mats): as Batch
//     b.as = "marble" | …        what the next puts are made of (null: told from their color)
//     b.lamp(x, y, z, color, power)   a light in the room (its glowing pieces are lights by themselves)
//     b.boxes                    what stands where: [{ x0, x1, y0, y1, z0, z1 }] in the world (for furnishing round it)
//   const L = roomLight(renderer, { low, room, floor })   { toon, gem, glow, pane, shaft }, set(lamps, win), update(t, sun), dispose()
//   outdoorMats({ low })         the same surfaces for the stations that stand in the town (the sun lights those)
import * as THREE from "three";
import { PRIM, tone } from "/realm/citadel/kit.js";
import { NOISE } from "../../engine/land.js";
import { landMaterials } from "./scenery.js";

const KIND = { paint: 0, wood: 1, stone: 2, metal: 3, cloth: 4, leaf: 5, paper: 6, plaster: 7, marble: 8, toy: 9, brick: 10, iron: 11 };
const TAU = Math.PI * 2;

/* ---------- the shapes: unit-sized as kit.js's PRIM, round where those are faceted ---------- */
const lathe = (prof, seg) => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg);
function shape(g) { const i = g.index; return { pos: g.attributes.position.array, nrm: g.attributes.normal.array, idx: i ? i.array : null, n: g.attributes.position.count }; }
/** A turned drum, its rims cut (two rings close together keep the cut's shading off its flat ends). */
const drum = (seg, r = 1, c = 0.045) => {
  const P = [], N = [], I = [], ring = (rad, y, nr, ny) => { const o = P.length / 3; for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU, s = Math.sin(a), q = Math.cos(a); P.push(s * rad, y, q * rad), N.push(s * nr, ny, q * nr); } return o; };
  const join = (a, b) => { for (let i = 0; i < seg; i++) I.push(a + i, a + i + 1, b + i + 1, a + i, b + i + 1, b + i); };
  const lo = ring(1, -0.5 + c, 1, 0), hi = ring(r, 0.5 - c, 1, 0), t0 = ring(r - c, 0.5, 0, 1), b0 = ring(1 - c, -0.5, 0, -1);
  join(lo, hi), join(hi, t0), join(b0, lo);
  const cap = (o, y, ny) => { const m = P.length / 3; P.push(0, y, 0), N.push(0, ny, 0); for (let i = 0; i < seg; i++) ny > 0 ? I.push(m, o + i, o + i + 1) : I.push(m, o + i + 1, o + i); };
  cap(t0, 0.5, 1), cap(b0, -0.5, -1);
  return { pos: new Float32Array(P), nrm: new Float32Array(N), idx: I, n: P.length / 3 };
};
/** Broken rock: a ball cut by a few planes, flat where they cut. */
function rock(seed) {
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, v = new THREE.Vector3(), cuts = [];
  let s = seed * 7919 + 13; const R = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), s / 4294967296);
  for (let i = 0; i < 13; i++) cuts.push([new THREE.Vector3(R() - 0.5, (R() - 0.5) * 0.9, R() - 0.5).normalize(), 0.62 + R() * 0.3]);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); let r = 1; for (const [n, d] of cuts) { const k = v.dot(n); if (k > 0.01) r = Math.min(r, d / k); } v.multiplyScalar(r * 1.12), p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return shape(g);
}
let HI = null;
const hi = () => (HI ??= {
  cyl: drum(32), fine: drum(12, 1, 0.12), mid: drum(20), trunk: drum(18, 0.7), cask: shape(lathe([[0, 0.47], [0.72, 0.47], [0.73, 0.5], [0.78, 0.5], [0.86, 0.37], [0.94, 0.22], [0.985, 0.08], [0.985, -0.08], [0.94, -0.22], [0.86, -0.37], [0.78, -0.5], [0, -0.5]].reverse(), 30)), cone: shape(lathe([[0, 0.5], [0.02, 0.49], [0.97, -0.47], [1, -0.5], [0.96, -0.5], [0, -0.5]].reverse(), 28)),
  sph: shape(new THREE.SphereGeometry(1, 28, 18)), ball: shape(new THREE.SphereGeometry(1, 14, 10)), half: shape(new THREE.SphereGeometry(1, 28, 10, 0, TAU, 0, Math.PI / 2)),
  tor: shape(new THREE.TorusGeometry(1, 0.22, 12, 40)), ring: shape(new THREE.TorusGeometry(1, 0.08, 10, 56)), arch: shape(new THREE.TorusGeometry(1, 0.18, 12, 28, Math.PI)), rock: [1, 2, 3, 4].map(rock),
});
const same = { cyl6: "cyl", cone6: "cone" };

/* ---------- told from its color: what a piece is made of ---------- */
const H = {}, kinds = new Map(), made = new Map();
/** Says what a color is made of, where its look alone would tell it wrong. */
export const madeOf = (what, ...colors) => { for (const c of colors) made.set(tone(c).getHex(THREE.SRGBColorSpace), KIND[what]); };
function kindOf(c, prim, w, h, d, flat) {
  const key = `${c.getHex(THREE.SRGBColorSpace)}`;
  if (made.size) { const m = made.get(c.getHex(THREE.SRGBColorSpace)); if (m !== undefined) return m; }
  let k = kinds.get(key);
  if (!k) kinds.set(key, (k = { ...c.getHSL(H, THREE.SRGBColorSpace) }));
  const { h: hue, s, l } = k, thin = Math.min(w, h, d) < 0.05 && [w, h, d].sort((a, b) => a - b)[1] > 0.22;
  if (hue > 0.19 && hue < 0.45 && s > 0.2 && (flat || prim === "ico" || prim === "dod")) return KIND.leaf;
  if (hue > 0.1 && hue < 0.16 && s > 0.42 && l > 0.38 && l < 0.74) return KIND.metal; // gilt and brass
  const red = (hue < 0.032 || hue > 0.94) && s > 0.34, wood = !red && (hue < 0.115 || hue > 0.975);
  if (!flat && h < 0.06 && w > 0.8 && d > 0.8 && !wood) return prim === "box" ? KIND.cloth : KIND.marble; // a rug; an inlay in the floor
  if (/^cyl/.test(prim) && h > 2.2 && Math.min(w, d) > 0.7 && !(wood && s > 0.2)) return KIND.marble; // a column
  if (s < 0.3 && l < 0.2) return KIND.iron;
  if (hue > 0.68 && s < 0.4 && l < 0.45) return KIND.iron; // (plum iron)
  if (hue > 0.5 && hue < 0.68 && s < 0.36 && l < 0.74) return l < 0.36 ? KIND.iron : KIND.metal; // steel
  if (red) return thin ? KIND.cloth : KIND.paint;
  if ((hue < 0.115 || hue > 0.97) && s >= 0.2 && s < 0.78 && l < 0.6) return KIND.wood;
  if (s < 0.34 && l >= 0.2 && l < 0.72) return KIND.stone;
  if (l >= 0.72 && s < 0.6) return thin ? KIND.paper : KIND.plaster;
  return thin ? KIND.cloth : KIND.paint;
}

/* ---------- the batch ---------- */
class Soup {
  constructor() { this.n = 0; this.i = 0; this.size(1024, 4096); }
  size(n, i) {
    const old = this.P ? { ...this } : null;
    if (n) { this.P = new Float32Array(n * 3), this.N = new Int8Array(n * 4), this.C = new Float32Array(n * 3), this.O = new Float32Array(n * 3), this.K = new Float32Array(n * 4), this.L = new Int8Array(n * 4); if (old) for (const a of "PNCOKL") this[a].set(old[a]); }
    if (i) { this.I = new Uint32Array(i); if (old) this.I.set(old.I); }
  }
  room(n, i) { let a = this.P.length / 3, b = this.I.length; const A = a, B = b; while (this.n + n > a) a *= 2; while (this.i + i > b) b *= 2; if (a !== A || b !== B) this.size(a !== A ? a : 0, b !== B ? b : 0); }
}
const M = new THREE.Matrix4(), T = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const DARK = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1);
// a box's faces: its normal's axis and side, the two axes across it
const FACES = [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]];

export class RoomBatch {
  constructor() { this.bufs = {}, this.base = new THREE.Matrix4(), this.scale = 1, this.as = null, this.lamps = [], this.boxes = [], this.count = 0; }
  at(x, z, ry = 0, s = 1, y = 0) { this.scale = s; this.base.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), ONE); return this; }
  /** A light: where (in the frame of the last at()), its color, how strong. */
  lamp(x, y, z, color, power = 1) { const s = this.scale; V.set(x * s, y * s, z * s).applyMatrix4(this.base); this.lamps.push({ x: V.x, y: V.y, z: V.z, c: new THREE.Color(color[0] === "=" ? color.slice(1) : color), power }); return this; }
  put(kind, prim, color, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
    const k = this.scale, c = typeof color === "string" ? tone(color) : color, flat = kind === "flat";
    (sx *= k), (sy *= k), (sz *= k);
    M.compose(V.set(x * k, y * k, z * k), Q.setFromEuler(E.set(rx, ry, rz)), ONE).premultiply(this.base);
    const lit = kind === "toon" || flat, b = (this.bufs[lit ? "toon" : kind] ||= new Soup()), G = hi();
    this.count++;
    const ax = Math.abs(sx), ay = Math.abs(sy), az = Math.abs(sz);
    if (!lit) {
      if (kind === "glow") this.shine(prim, c, ax, ay, az);
      const g = G[same[prim] ?? prim];
      return g && g.pos ? this.turned(b, g, M, sx, sy, sz, c, 0, 0, prim) : this.plain(b, PRIM[prim], M, sx, sy, sz, c, 0, prim);
    }
    const dy = prim === "box" || /cyl|cone|trunk|cask|pyr/.test(prim) ? ay : ay * 2, wide = prim === "box" ? 1 : 2;
    const as = this.as ? KIND[this.as] : kindOf(c, prim, ax * wide, dy, az * wide, flat), seed = ((this.count * 0.61803) % 1) * 0.9;
    this.mark(prim, ax, ay, az);
    if (prim === "box") return this.box(b, ax, ay, az, c, as, seed);
    if (prim === "ico" || prim === "dod") {
      if (as === KIND.leaf) return this.leaves(b, ax, ay, az, c, seed);
      if (as === KIND.stone || as === KIND.iron || flat) return this.turned(b, G.rock[this.count % 4], M, sx, sy, sz, c, as, seed, prim);
    }
    if (/^cyl/.test(prim)) return this.turned(b, Math.max(ax, az) < 0.05 ? G.fine : Math.max(ax, az) < 0.3 ? G.mid : G.cyl, M, sx, sy, sz, c, as, seed, prim);
    if (prim === "sph") return this.turned(b, Math.max(ax, ay, az) < 0.06 ? G.ball : G.sph, M, sx, sy, sz, c, as, seed, prim);
    const g = G[same[prim] ?? prim];
    return g && g.pos ? this.turned(b, g, M, sx, sy, sz, c, as, seed, prim) : this.plain(b, PRIM[prim], M, sx, sy, sz, c, as, prim, seed);
  }
  /** A cask of oak staves in iron hoops: r at its middle, h tall, standing at (x, y, z). */
  cask(x, y, z, r = 0.5, h = 1.1) {
    this.put("toon", "cask", "#8d6239", x, y + h / 2, z, r, h, r);
    for (const [o, q] of [[0.1, 0.985], [0.33, 0.885], [0.45, 0.815]]) for (const s of [-1, 1]) this.put("toon", "ring", "#38383b", x, y + h / 2 + s * o * h, z, r * q, r * q, 0.45, Math.PI / 2);
    this.put("toon", "sph", "#4a2f1b", x, y + h * 0.5, z + r * 0.97, 0.035);
    return this;
  }
  /** What a glowing piece lights: by its size, its color its own (thin strips only shine). */
  shine(prim, c, x, y, z) {
    const s = [x, y, z].sort((a, b) => a - b);
    if (s[0] < 0.045 || prim === "star" || /ring/.test(prim) || prim === "arch") return;
    const p = M.elements, power = Math.min(2.6, 0.35 + 5 * s[1] * s[2]);
    const near = this.lamps.find((l) => l.own && Math.hypot(l.x - p[12], l.y - p[13], l.z - p[14]) < 1.3);
    if (near) return void (near.power = Math.min(3, near.power + power * 0.3));
    this.lamps.push({ x: p[12], y: p[13] + 0.1, z: p[14], c: c.clone(), power, own: true });
  }
  mark(prim, x, y, z) {
    const e = M.elements, w = prim === "box" ? 0.5 : 1, h = prim === "box" || /cyl|cone|trunk|cask|pyr/.test(prim) ? 0.5 : 1;
    const rx = Math.abs(e[0]) * x * w + Math.abs(e[4]) * y * h + Math.abs(e[8]) * z * w, ry = Math.abs(e[1]) * x * w + Math.abs(e[5]) * y * h + Math.abs(e[9]) * z * w, rz = Math.abs(e[2]) * x * w + Math.abs(e[6]) * y * h + Math.abs(e[10]) * z * w;
    this.boxes.push({ x0: e[12] - rx, x1: e[12] + rx, y0: e[13] - ry, y1: e[13] + ry, z0: e[14] - rz, z1: e[14] + rz });
  }
  vert(b, m, x, y, z, nx, ny, nz, c, ox, oy, oz, hx, hy, hz, w) {
    const e = m.elements, i = b.n++, o = i * 3, q = i * 4;
    b.P[o] = e[0] * x + e[4] * y + e[8] * z + e[12], b.P[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13], b.P[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    b.N[q] = 127 * (e[0] * nx + e[4] * ny + e[8] * nz), b.N[q + 1] = 127 * (e[1] * nx + e[5] * ny + e[9] * nz), b.N[q + 2] = 127 * (e[2] * nx + e[6] * ny + e[10] * nz);
    b.L[q] = 127 * nx, b.L[q + 1] = 127 * ny, b.L[q + 2] = 127 * nz;
    b.C[o] = c.r, b.C[o + 1] = c.g, b.C[o + 2] = c.b;
    b.O[o] = ox, b.O[o + 1] = oy, b.O[o + 2] = oz;
    b.K[q] = hx, b.K[q + 1] = hy, b.K[q + 2] = hz, b.K[q + 3] = w;
    return i;
  }
  /** A box with its edges cut: six faces, twelve cuts, eight corners, 24 corners in all (each face keeps its own shading). */
  box(b, w, h, d, c, as, seed) {
    const half = [w / 2, h / 2, d / 2], r = Math.min(0.022, Math.min(w, h, d) * 0.16), id = [], m = new THREE.Matrix4().copy(M);
    b.room(24, 132);
    for (const [a, s, u, v] of FACES) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0], n = [0, 0, 0];
      p[a] = s * half[a], p[u] = i * (half[u] - r), p[v] = j * (half[v] - r), n[a] = s;
      id.push(this.vert(b, m, p[0], p[1], p[2], n[0], n[1], n[2], c, p[0], p[1], p[2], half[0], half[1], half[2], as + seed));
    }
    const I = b.I, tri = (x, y, z) => { I[b.i++] = x, I[b.i++] = y, I[b.i++] = z; };
    for (let f = 0; f < 6; f++) { const o = f * 4; tri(id[o], id[o + 1], id[o + 2]), tri(id[o], id[o + 2], id[o + 3]); }
    // the vertex of face f at the box's corner (x, y, z signs)
    const at = (f, sg) => { const [, , u, v] = FACES[f], i = sg[u], j = sg[v]; return id[f * 4 + (j < 0 ? (i < 0 ? 0 : 1) : i > 0 ? 2 : 3)]; };
    const faceOf = (axis, s) => axis * 2 + (s > 0 ? 0 : 1);
    for (let e = 0; e < 3; e++) { // the cuts that run along axis e
      const u = (e + 1) % 3, v = (e + 2) % 3;
      for (const su of [-1, 1]) for (const sv of [-1, 1]) {
        const A = [0, 0, 0], B = [0, 0, 0]; A[u] = B[u] = su, A[v] = B[v] = sv, A[e] = -1, B[e] = 1;
        const f = faceOf(u, su), g = faceOf(v, sv), a0 = at(f, A), a1 = at(f, B), b0 = at(g, A), b1 = at(g, B);
        su * sv > 0 ? (tri(a0, b0, b1), tri(a0, b1, a1)) : (tri(a0, b1, b0), tri(a0, a1, b1));
      }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) { const sg = [x, y, z], a = at(faceOf(0, x), sg), q = at(faceOf(1, y), sg), t = at(faceOf(2, z), sg); x * y * z > 0 ? tri(a, q, t) : tri(a, t, q); }
  }
  turned(b, g, m0, sx, sy, sz, c, as, seed, prim) {
    const m = new THREE.Matrix4().copy(m0), { pos, nrm, idx, n } = g, k = idx ? idx.length : n, back = sx * sy * sz < 0, hy = (/cyl|cone|trunk/.test(prim) ? 0.5 : 1) * Math.abs(sy), o = b.n;
    b.room(n, k);
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3] * sx, y = pos[i * 3 + 1] * sy, z = pos[i * 3 + 2] * sz;
      let a = nrm[i * 3] / sx, e = nrm[i * 3 + 1] / sy, f = nrm[i * 3 + 2] / sz; const l = Math.hypot(a, e, f) || 1; (a /= l), (e /= l), (f /= l);
      this.vert(b, m, x, y, z, a, e, f, c, x, y, z, -Math.abs(sx), hy, Math.abs(sz), as + seed);
    }
    for (let i = 0; i < k; i += 3) { const a = idx ? idx[i] : i, e = idx ? idx[i + 1] : i + 1, f = idx ? idx[i + 2] : i + 2; b.I[b.i++] = o + a, b.I[b.i++] = o + (back ? f : e), b.I[b.i++] = o + (back ? e : f); }
  }
  plain(b, g, m0, sx, sy, sz, c, as, prim, seed = 0) { this.turned(b, (g.shape ??= { pos: g.pos, nrm: g.nrm, idx: null, n: g.pos.length / 3 }), m0, sx, sy, sz, c, as, seed, prim); }
  /** A bush: a dark heart and a coat of leaves, each folded down its middle. */
  leaves(b, w, h, d, c, seed) {
    const m = new THREE.Matrix4().copy(M), R = Math.max(w, h, d), n = Math.round(Math.min(230, 70 + R * 190)), L = Math.min(0.15, 0.05 + R * 0.12), hx = hi().ball;
    DARK.copy(c).multiplyScalar(0.34), this.turned(b, hx, m, w * 0.8, h * 0.8, d * 0.8, DARK, KIND.leaf, seed, "sph");
    b.room(n * 6, n * 12);
    const up = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3(), tip = new THREE.Vector3(), C = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996 + seed * 40, j = ((i * 0.7548 + seed * 9) % 1), q = 0.8 + 0.26 * j;
      out.set(r * Math.sin(a), y, r * Math.cos(a)), up.set(Math.sin(i * 12.9), 0.5 + 0.5 * j, Math.cos(i * 7.3)).normalize(), side.crossVectors(out, up).normalize(), tip.crossVectors(side, out).addScaledVector(out, 0.55 + 0.5 * j).normalize();
      const x0 = out.x * w * q, y0 = out.y * h * q, z0 = out.z * d * q, l = L * (0.75 + 0.6 * j), wd = l * 0.42, k = (0.72 + 0.5 * j) * (0.78 + 0.22 * (y + 1)), o = b.n;
      C.copy(c).multiplyScalar(k), (C.r *= 0.9 + 0.35 * ((i * 0.37) % 1));
      const v = (t, s, e) => this.vert(b, m, x0 + tip.x * l * t + side.x * wd * s + out.x * e, y0 + tip.y * l * t + side.y * wd * s + out.y * e, z0 + tip.z * l * t + side.z * wd * s + out.z * e, out.x * 0.8 + side.x * s * 0.35, out.y * 0.8 + side.y * s * 0.35 + 0.2, out.z * 0.8 + side.z * s * 0.35, C, t, s, 0, -1, 1, 1, KIND.leaf + seed);
      v(0, 0, 0), v(0.45, -1, l * 0.16), v(0.45, 1, l * 0.16), v(0.5, 0, 0), v(1, 0, -l * 0.12);
      for (const t of [0, 1, 3, 0, 3, 2, 1, 4, 3, 3, 4, 2]) b.I[b.i++] = o + t;
    }
  }
  /** Bare triangles under a matrix, in color c times their own (a still Sendling, a rock of nature's). */
  raw(kind, { pos, nrm, col }, m, c) {
    const b = (this.bufs[kind === "flat" ? "toon" : kind] ||= new Soup()), n = pos.length / 3, C = new THREE.Color(), e = m.elements, s = Math.hypot(e[0], e[1], e[2]) || 1, u = new THREE.Matrix4().copy(m).scale(V.set(1 / s, 1 / s, 1 / s));
    b.room(n, n);
    for (let i = 0; i < n; i++) { C.copy(c ?? WHITE); if (col) (C.r *= col[i * 3]), (C.g *= col[i * 3 + 1]), (C.b *= col[i * 3 + 2]); const x = pos[i * 3] * s, y = pos[i * 3 + 1] * s, z = pos[i * 3 + 2] * s; b.I[b.i++] = this.vert(b, u, x, y, z, nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2], C, x, y, z, -1, 1, 1, KIND.toy); }
  }
  /** Another geometry taken in as it stands in the last at()'s frame (a turned column), made of `as`. */
  take(g, as, m = null) {
    const b = (this.bufs.toon ||= new Soup()), p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, x = g.index, o = b.n, C = new THREE.Color(), s = this.scale, u = T.copy(this.base);
    if (m) u.multiply(m);
    const W = new THREE.Matrix4().copy(u), k = KIND[as] + 0.3;
    b.room(p.count, x.count);
    for (let i = 0; i < p.count; i++) { C.setRGB(c.getX(i), c.getY(i), c.getZ(i)); const X = p.getX(i) * s, Y = p.getY(i) * s, Z = p.getZ(i) * s; this.vert(b, W, X, Y, Z, n.getX(i), n.getY(i), n.getZ(i), C, X, Y, Z, -1, 9, 1, k); }
    for (let i = 0; i < x.count; i++) b.I[b.i++] = o + x.getX(i);
  }
  empty() { return !Object.values(this.bufs).some((b) => b.n); }
  geometry(kind) {
    const b = this.bufs[kind];
    if (!b || !b.n) return null;
    const g = new THREE.BufferGeometry(), n = b.n;
    g.setAttribute("position", new THREE.BufferAttribute(b.P.slice(0, n * 3), 3)), g.setAttribute("normal", new THREE.BufferAttribute(b.N.slice(0, n * 4), 4, true)), g.setAttribute("color", new THREE.BufferAttribute(b.C.slice(0, n * 3), 3));
    if (kind === "toon") g.setAttribute("aO", new THREE.BufferAttribute(b.O.slice(0, n * 3), 3)), g.setAttribute("aK", new THREE.BufferAttribute(b.K.slice(0, n * 4), 4)), g.setAttribute("aN", new THREE.BufferAttribute(b.L.slice(0, n * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? b.I.slice(0, b.i) : new Uint16Array(b.I.subarray(0, b.i)), 1));
    g.computeBoundingSphere();
    return g;
  }
  flush(group, mats, { shadow = true } = {}) {
    for (const kind of Object.keys(this.bufs)) {
      const g = this.geometry(kind);
      if (!g) continue;
      const m = new THREE.Mesh(g, mats[kind]);
      m.castShadow = shadow && kind !== "glow" && kind !== "water", m.receiveShadow = kind !== "glow", m.matrixAutoUpdate = false;
      group.add(m);
    }
    this.bufs = {};
    return group;
  }
}

/* ---------- the surfaces ---------- */
const N_LAMPS = 14, N_LOW = 6;
const VERT = `attribute vec3 aO; attribute vec4 aK; attribute vec3 aN; varying vec3 vO, vOn, vWp; varying vec4 vK;`;
const FRAG = /* glsl */ `varying vec3 vO, vOn, vWp; varying vec4 vK; float rH, rR, rM, rS;
${NOISE}
// what a piece is made of, at vO (meters, in the piece's own frame): its color, its height (rH), roughness, metal, sheen
vec3 surface(vec3 c) {
  float kind = floor(vK.w + 0.001), seed = fract(vK.w + 0.001) * 61.0; vec3 h = abs(vK.xyz), o = vO + seed * 1.7;
  float px = length(fwidth(vO)), k1 = 1.0 - smoothstep(0.0015, 0.009, px), k2 = 1.0 - smoothstep(0.012, 0.06, px); bool box = vK.x > 0.0;
  vec3 e = h - abs(vO), an = abs(vOn); float edge = box ? max(min(e.x, e.y), min(max(e.x, e.y), e.z)) : 1.0;
  float broad = n31(o * 1.3), worn = (1.0 - smoothstep(0.0, 0.016 + px, edge)) * smoothstep(0.34, 0.62, n31(o * 6.0));
  vec2 q = an.x > an.y && an.x > an.z ? vO.zy : an.y > an.z ? vO.xz : vO.xy, qh = an.x > an.y && an.x > an.z ? h.zy : an.y > an.z ? h.xz : h.xy;
  rH = 0.0, rR = 0.6, rM = 0.0, rS = 0.0;
  if (kind < 0.5) { // painted wood: brushed on, worn through at the edges
    float br = n31(o * vec3(9.0, 60.0, 9.0)); c *= 0.9 + 0.14 * broad + 0.1 * (br - 0.5) * k2; c = mix(c, vec3(0.24, 0.13, 0.06), 0.6 * worn * float(box)); rR = 0.4 + 0.2 * br + 0.3 * worn; rH = 0.0006 * br * k1;
  } else if (kind < 1.5) { // wood: its grain along its length, sawn into boards where it's wide
    vec3 ax = h.x >= h.y && h.x >= h.z ? vec3(1, 0, 0) : h.y >= h.z ? vec3(0, 1, 0) : vec3(0, 0, 1); float along = dot(vO, ax), len = dot(h, ax), end = step(0.7, dot(an, ax)), seam = 0.0, id = 0.0;
    vec3 ay = ax.x > 0.5 ? (h.y > h.z ? vec3(0, 1, 0) : vec3(0, 0, 1)) : ax.y > 0.5 ? (h.x > h.z ? vec3(1, 0, 0) : vec3(0, 0, 1)) : (h.x > h.y ? vec3(1, 0, 0) : vec3(0, 1, 0)); float wide = dot(h, ay);
    if (box && wide > 0.16 && dot(an, ay) < 0.5) { float n = max(1.0, floor(wide / 0.085 + 0.5)), t = (dot(vO, ay) / wide * 0.5 + 0.5) * n, f = fract(t), w = wide * 2.0 / n; id = floor(t); seam = 1.0 - smoothstep(0.0, 0.0035 + px * 0.8, min(f, 1.0 - f) * w);
      if (len > 1.3) { float cut = along + 1.7 * h21(vec2(id, seed)), g = fract(cut / 2.3) * 2.3; id += 13.0 * floor(cut / 2.3); seam = max(seam, 1.0 - smoothstep(0.0, 0.003 + px * 0.8, min(g, 2.3 - g))); } }
    vec3 s = mix(vec3(1.0), vec3(0.045), ax), g = (o + id * 3.7) * s; float warp = n31(g * 5.0), ring = n31(g * vec3(17.0) + warp * 1.8), fine = n31(g * 130.0), pore = smoothstep(0.66, 0.86, n31(g * 210.0 + 5.0));
    float kr = 1.0 - smoothstep(0.0025, 0.014, px); ring = mix(0.5, 0.5 + 0.5 * sin(ring * 21.0), kr);
    float tone = 0.78 + 0.36 * h21(vec2(id * 1.7, seed + 2.0)); c *= tone * (0.8 + 0.24 * ring * k2 + 0.2 * (1.0 - k2) + 0.2 * (fine - 0.5) * k1 + 0.16 * (broad - 0.5)); c *= vec3(1.04, 1.0, 0.95);
    c *= (1.0 - 0.3 * pore * k1) * (1.0 - 0.66 * seam) * (1.0 - 0.3 * end); c = mix(c, c * 1.55 + 0.02, 0.5 * worn);
    rR = 0.42 + 0.18 * ring + 0.12 * fine + 0.2 * end; rH = 0.0011 * ring * k1 + 0.0007 * fine * k1 - 0.004 * seam * k2 - 0.0006 * pore * k1;
  } else if (kind < 2.5) { // cut stone
    float m = n31(o * 4.6), f = n31(o * 38.0), sp = n31(o * 130.0); c *= 0.76 + 0.24 * broad + 0.2 * m + (0.16 * (f - 0.5) * k2 + 0.14 * (sp - 0.5) * k1); c = mix(c, c * vec3(1.05, 0.98, 0.87), n31(o * 0.7 + 4.0));
    if (box && min(qh.x, qh.y) > 0.75) { vec2 b = q / vec2(0.92, 0.46); b.x += 0.5 * mod(floor(b.y), 2.0); vec2 id = floor(b), fr = fract(b); float j = min(min(fr.x, 1.0 - fr.x) * 0.92, min(fr.y, 1.0 - fr.y) * 0.46), jt = 1.0 - smoothstep(0.004, 0.012 + px, j); c *= (0.82 + 0.32 * h21(id + seed)) * (1.0 - 0.5 * jt); rH -= 0.008 * jt; }
    c = mix(c, c * 1.25, 0.6 * worn); rR = 0.74 + 0.18 * f; rH += 0.004 * m * k2 + 0.0016 * f * k1;
  } else if (kind < 3.5) { // brass, gilt, steel: brushed, handled
    float br = n31(o * vec3(14.0, 240.0, 14.0)), pat = smoothstep(0.5, 0.78, n31(o * 7.0)); c *= 0.94 + 0.14 * (br - 0.5) * k1; c = mix(c, c * vec3(0.52, 0.44, 0.34), 0.5 * pat); rM = 0.95; rR = 0.24 + 0.12 * br + 0.24 * pat; rH = 0.0002 * br * k1;
  } else if (kind < 4.5) { // cloth: woven, a stitched hem
    vec2 w = q * 330.0; float wv = 0.5 + 0.25 * (sin(w.x) * (sin(w.y * 0.5) > 0.0 ? 1.0 : -1.0) + sin(w.y)), fold = n21(q * vec2(5.0, 1.2) + seed); float hem = box ? (1.0 - smoothstep(0.0015, 0.004 + px, abs(edge - 0.035))) * step(0.45, fract((q.x + q.y) * 34.0)) : 0.0;
    c *= 0.8 + 0.22 * fold + 0.22 * (wv - 0.5) * k1; c = mix(c, c * 1.7 + 0.05, 0.6 * hem * k2); rR = 0.94; rS = 0.32; rH = 0.0007 * wv * k1 + 0.004 * fold;
  } else if (kind < 5.5) { c *= 0.9 + 0.3 * vO.x; rR = 0.62; rS = 0.12; } // leaves
  else if (kind < 6.5) { // paper and parchment
    float f = n31(o * 90.0); c *= 0.93 + 0.07 * broad + 0.05 * (f - 0.5) * k1; c = mix(c, c * vec3(0.8, 0.66, 0.44), box ? 0.55 * (1.0 - smoothstep(0.0, 0.03, edge)) : 0.0); rR = 0.9; rH = 0.0003 * f * k1;
  } else if (kind < 7.5) { // plaster: floated on by hand
    float t = n31(o * vec3(2.6, 3.4, 2.6)), f = n31(o * 26.0); c *= 0.9 + 0.1 * t + 0.05 * (f - 0.5) * k2; c = mix(c, c * vec3(0.93, 0.87, 0.76), 0.6 * smoothstep(0.45, 0.8, broad)); rR = 0.86 + 0.1 * f; rH = 0.004 * t * k2 + 0.0012 * f * k1;
  } else if (kind < 8.5) { // marble: veined, polished
    vec3 p = o * 1.15 + 1.5 * vec3(n31(o * 1.7), n31(o * 1.7 + 7.0), n31(o * 1.7 + 13.0)); float v = abs(n31(p * 1.6) - 0.5), v2 = abs(n31(p * 4.3 + 3.0) - 0.5), a = 1.0 - smoothstep(0.0, 0.03 + px, v), b = (1.0 - smoothstep(0.0, 0.035 + px, v2)) * k2;
    c *= 0.9 + 0.14 * broad; c = mix(c, c * vec3(0.6, 0.56, 0.52), 0.55 * a + 0.24 * b); rR = 0.17 + 0.1 * n31(o * 9.0) + 0.1 * a; rS = 0.0;
  } else if (kind < 9.5) { rR = 0.36; } // the people: smooth and bright
  else if (kind < 10.5) { // brick
    vec2 b = q / vec2(0.24, 0.085); b.x += 0.5 * mod(floor(b.y), 2.0); vec2 id = floor(b), fr = fract(b); float j = min(min(fr.x, 1.0 - fr.x) * 0.24, min(fr.y, 1.0 - fr.y) * 0.085), jt = (1.0 - smoothstep(0.003, 0.008 + px, j)) * (1.0 - smoothstep(0.02, 0.09, px)), t = h21(id + seed), f = n31(o * 48.0);
    c *= 0.68 + 0.5 * t * k2 + 0.25 * (1.0 - k2) + 0.2 * (f - 0.5) * k1; c = mix(c, vec3(0.5, 0.45, 0.37), jt * 0.8); rR = 0.84; rH = -0.007 * jt + 0.0016 * f * k1 + 0.002 * t;
  } else { // iron: hammered, rubbed bright at its edges
    float d = n31(o * 26.0), f = n31(o * 120.0); c *= 0.86 + 0.3 * d; c = mix(c, vec3(0.34, 0.33, 0.32), 0.55 * worn); c = mix(c, vec3(0.2, 0.1, 0.05), 0.16 * smoothstep(0.5, 0.95, n31(o * 5.0))); rM = 0.7; rR = 0.46 + 0.2 * f; rH = 0.0022 * d * k2;
  }
  return c;
}`;
const LAMPS = /* glsl */ `
uniform vec4 uLamp[LAMPS]; uniform vec3 uLampC[LAMPS]; uniform vec4 uRoom, uWin; uniform vec3 uSun, uSunDir, uFloor, uFrame;
// the room's own light: its lamps, what the floor and the ceiling give back, the sun through its high windows
void roomLit(inout ReflectedLight R, vec3 n, vec3 diff, vec3 spec, float rough) {
  vec3 N = inverseTransformDirection(n, viewMatrix), Vw = normalize(cameraPosition - vWp); float a = max(rough * rough, 0.03), a2 = a * a, nv = max(dot(N, Vw), 0.0);
  float y = vWp.y - uRoom.x, H = uRoom.y, shut = (1.0 - 0.38 * exp(-y * 1.3) * (1.0 - abs(N.y))) * (1.0 - 0.42 * exp(-(H - y) * 0.9));
  for (int i = 0; i < LAMPS; i++) {
    vec4 L = uLamp[i]; if (L.w <= 0.0) break;
    vec3 d = L.xyz - vWp; float q = dot(d, d); vec3 l = d * inversesqrt(q + 1e-4), h = normalize(l + Vw);
    float f = L.w / (0.5 + 0.42 * q) * (1.0 - smoothstep(90.0, 240.0, q)), nl = clamp((dot(N, l) + 0.18) / 1.18, 0.0, 1.0), nh = max(dot(N, h), 0.0), D = a2 / max(PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0), 1e-4);
    R.directDiffuse += uLampC[i] * (f * nl) * diff; R.directSpecular += min(uLampC[i] * (f * nl * D * 0.22) * spec, vec3(4.0));
  }
  R.indirectDiffuse += diff * mix(uFloor, vec3(1.0, 0.95, 0.86), 0.5 + 0.5 * N.y) * uRoom.z * shut;
  // the sun: back along its way to the wall the windows are in, and through one of them or not
  vec2 p = vWp.xz - uFrame.xy; float cs = cos(uFrame.z), sn = sin(uFrame.z); vec3 r = vec3(p.x * cs - p.y * sn, y, p.x * sn + p.y * cs), nr = vec3(N.x * cs - N.z * sn, N.y, N.x * sn + N.z * cs);
  float t = (uWin.x - r.x) / uSunDir.x, hy = r.y + uSunDir.y * t, hz = r.z + uSunDir.z * t, nd = max(dot(nr, uSunDir), 0.0);
  if (t > 0.05 && nd > 0.0 && uWin.w > 0.0) {
    float bay = abs(fract((hz - 5.0) / 4.0 + 0.5) - 0.5) * 4.0, soft = 0.03 + 0.012 * t, top = uWin.z - uWin.w, in1 = 1.0 - smoothstep(uWin.w - soft, uWin.w + soft, bay), in2 = smoothstep(uWin.y - soft, uWin.y + soft, hy);
    float round = hy > top ? length(vec2(bay, hy - top)) : bay, in3 = 1.0 - smoothstep(uWin.w - soft, uWin.w + soft, round), bar = smoothstep(0.02, 0.02 + soft, bay) * smoothstep(0.02, 0.02 + soft, abs(fract((hy - uWin.y) / 0.62 + 0.5) - 0.5) * 0.62);
    float on = in1 * in2 * in3 * (0.35 + 0.65 * bar) * step(3.0, hz + 0.9) * step(hz, uRoom.w - 1.0);
    vec3 hs = normalize(nr); R.directDiffuse += uSun * (on * nd) * diff; R.directSpecular += uSun * on * spec * (0.05 + 0.5 * pow(1.0 - nv, 5.0));
  }
}`;

function surfaceMaterial({ low = false, indoor = false, name }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, name });
  const n = low ? N_LOW : N_LAMPS;
  if (indoor) m.userData.U = { uLamp: { value: Array.from({ length: n }, () => new THREE.Vector4()) }, uLampC: { value: Array.from({ length: n }, () => new THREE.Color(0, 0, 0)) }, uRoom: { value: new THREE.Vector4(0, 8, 0.5, 20) }, uWin: { value: new THREE.Vector4() }, uSun: { value: new THREE.Color(0, 0, 0) }, uSunDir: { value: new THREE.Vector3(1, 1, 0) }, uFloor: { value: new THREE.Color("#8a6a48") }, uFrame: { value: new THREE.Vector3() } };
  m.onBeforeCompile = (sh) => {
    if (indoor) Object.assign(sh.uniforms, m.userData.U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${VERT}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvO = aO; vK = aK; vOn = aN;")
      .replace("#include <project_vertex>", `#include <project_vertex>
      { vec4 w = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        w = instanceMatrix * w;
      #endif
      vWp = (modelMatrix * w).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${indoor ? `#define LAMPS ${n}\n` : ""}${FRAG}\n`)
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = surface(diffuseColor.rgb);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(rR, 0.08, 1.0);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = rM;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${low ? "" : "normal = bumped(normal, -vViewPosition, rH);"}`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      { float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); reflectedLight.indirectDiffuse += material.diffuseColor * rim * rS; }
      ${indoor ? "roomLit(reflectedLight, normal, material.diffuseColor * RECIPROCAL_PI * 3.0, material.specularColor, material.roughness);" : ""}`);
    if (indoor) sh.fragmentShader = sh.fragmentShader.replace("void main() {", `${LAMPS}\nvoid main() {`);
  };
  m.customProgramCacheKey = () => `roomLook1:${low}:${indoor}`;
  return m;
}

let OUT = null;
export function outdoorMats({ low = false } = {}) {
  if (OUT) return OUT;
  const L = landMaterials();
  return (OUT = { ...L, toon: surfaceMaterial({ low, name: "RoomOpen" }), gem: L.gem, glow: L.glow });
}

/** What polished things in a room give back: warm walls, a dark floor, bright lamps and one row of windows. */
let ENV = null;
function roomEnv(renderer) {
  if (ENV || !renderer) return ENV;
  const sc = new THREE.Scene(), add = (c, k, w, h, d, x, y, z, side = THREE.FrontSide) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side })); m.position.set(x, y, z), sc.add(m); };
  add("#8f7a5e", 0.62, 20, 9, 20, 0, 2, 0, THREE.BackSide), add("#4d3a28", 0.5, 20, 0.2, 20, 0, -2.4, 0), add("#fff2da", 0.8, 20, 0.2, 20, 0, 6.3, 0);
  for (let i = -2; i <= 2; i++) add("#dcebff", 5, 0.2, 2.4, 1.2, 9.7, 3.6, i * 3.6), add("#ffd9a0", 9, 0.5, 0.5, 0.5, -3 + (i % 2) * 5, 4.2, i * 3.4);
  const P = new THREE.PMREMGenerator(renderer);
  ENV = P.fromScene(sc, 0.03).texture;
  P.dispose(), sc.traverse((o) => { if (o.isMesh) o.geometry.dispose(), o.material.dispose(); });
  return ENV;
}

/** One room's materials and its light. room: { floor, h, w, d, door, ry }, win: { y0, y1, r } the high windows (on its +x side). */
export function roomLight(renderer, { low = false, room, floor = "#8a6a48" }) {
  const L = landMaterials(), toon = surfaceMaterial({ low, indoor: true, name: "RoomLook" }), U = toon.userData.U, n = low ? N_LOW : N_LAMPS;
  toon.envMap = roomEnv(renderer), toon.envMapIntensity = 0.62;
  let list = [];
  U.uRoom.value.set(room.floor, room.h, 0.3, room.d), U.uFloor.value.set(floor), U.uFrame.value.set(room.door[0], room.door[1], room.ry);
  U.uSunDir.value.set(0.78, 0.6, -0.17).normalize();
  const pane = new THREE.MeshBasicMaterial({ color: "#dcecff", vertexColors: true, name: "RoomPane" });
  const shaft = new THREE.MeshBasicMaterial({ color: "#fff0cf", transparent: true, opacity: 1, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, name: "RoomShaft" });
  // a beam is dust in the light: thin where you stand in it, thickest a few steps off, gone edge on
  shaft.customProgramCacheKey = () => "roomShaft1";
  shaft.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <project_vertex>", "#include <project_vertex>\nvAt = mvPosition.xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <opaque_fragment>", "vec3 fn = cross(dFdx(vAt), dFdy(vAt)); float len = max(length(fn), 1e-9), face = abs(dot(fn / len, normalize(vAt)));\noutgoingLight *= smoothstep(2.5, 14.0, length(vAt)) * smoothstep(0.02, 0.45, face);\n#include <opaque_fragment>");
  };
  const day = new THREE.Color();
  return {
    toon, gem: L.gem, glow: L.glow, pane, shaft, dir: U.uSunDir.value,
    /** Its lamps (the strongest it can hold) and its high windows. */
    set(lamps, win) {
      const own = [];
      for (const l of lamps) { // (a hearth's many flames are one light)
        const near = own.find((o) => o.own && l.own && Math.hypot(o.x - l.x, o.y - l.y, o.z - l.z) < 1.5);
        near ? (near.power = Math.min(3.4, near.power + l.power * 0.25)) : own.push({ ...l });
      }
      list = own.sort((a, b) => b.power - a.power).slice(0, n).map((l) => ({ ...l, fire: l.c.r > l.c.b * 2.2 && l.c.g < l.c.r * 0.85, at: l.x * 3.1 + l.z }));
      U.uLamp.value.forEach((v, i) => { const l = list[i]; if (!l) return void v.set(0, 0, 0, 0); v.set(l.x, l.y, l.z, l.power); const k = Math.max(l.c.r, l.c.g, l.c.b, 0.01); U.uLampC.value[i].copy(l.c).multiplyScalar(1 / k).lerp(WARM, l.own ? 0.15 : 0); });
      if (win) U.uWin.value.set(room.w / 2, win.y0, win.y1, win.r);
    },
    /** sun: the land's own { color, intensity } this frame, before the room's lamps take over. */
    update(t, sun) {
      if (sun) { const k = Math.min(1.25, sun.intensity / 3); day.copy(sun.color).multiplyScalar(k); U.uSun.value.copy(day).multiplyScalar(3.1); pane.color.set("#dcecff").lerp(day, 0.35).multiplyScalar(0.1 + 1.5 * k); shaft.color.copy(day).multiplyScalar(0.019); }
      for (let i = 0; i < list.length; i++) if (list[i].fire) U.uLamp.value[i].w = list[i].power * (0.86 + 0.1 * Math.sin(t * 11 + list[i].at) + 0.08 * Math.sin(t * 23.7 + list[i].at * 2));
    },
    dispose() { toon.dispose(), pane.dispose(), shaft.dispose(); },
  };
}
const WARM = new THREE.Color("#ffe2b4");
