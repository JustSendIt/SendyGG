// The shapes a cockpit is put together from (cabin.js): sheets and lofts, rounded boxes, tubes, turned knobs, stitches, and
// the kit that merges them all into one mesh, each corner carrying its color, its skin and how much of the sky it sees.
import * as THREE from "three";
import { SKIN } from "./cabinmats.js";

const FINISH = { plain: [0.5, 0], leather: [0.56, 0], suede: [0.96, 0], carbon: [0.3, 0.3], brushed: [0.32, 0.95], perforated: [0.62, 0], grain: [0.78, 0], quilt: [0.6, 0], cloth: [0.95, 0], wood: [0.3, 0], ribs: [0.9, 0], knurl: [0.34, 0.9], glow: [1, 0] };
/** A surface: [color, skin, roughness, metalness]; the last two are the skin's own unless given. */
export const surface = (m) => (typeof m === "string" ? [m, "plain", 0.5, 0] : [m[0], m[1] ?? "plain", m[2] ?? FINISH[m[1] ?? "plain"][0], m[3] ?? FINISH[m[1] ?? "plain"][1]]);

let coarse = false;
/** Fewer corners from here on (a low cabin), or as many as asked for. */
export const setCoarse = (on) => (coarse = on);
const geoOf = (pos, idx) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setIndex(idx), g.computeVertexNormals();
  return g;
};
/** Rows of points as a sheet. ring: each row closed on itself; caps: its two ends filled. */
export function skinOver(rows, { ring = false, caps = false } = {}) {
  const pos = [], idx = [], n = rows[0].length, m = ring ? n : n - 1;
  for (const r of rows) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < m; j++) { const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n; idx.push(a, b, c, b, d, c); }
  if (caps) for (const [i, flip] of [[0, true], [rows.length - 1, false]]) {
    const r = rows[i], o = pos.length / 3, c = [0, 1, 2].map((k) => r.reduce((s, p) => s + p[k], 0) / n);
    pos.push(...c);
    for (const p of r) pos.push(...p); // (its own corners: the end stays flat)
    for (let j = 0; j < n; j++) flip ? idx.push(o, o + 1 + ((j + 1) % n), o + 1 + j) : idx.push(o, o + 1 + j, o + 1 + ((j + 1) % n));
  }
  return geoOf(pos, idx);
}
/** A closed shape turned to face out (by the volume its corners make), or a sheet to face a point. */
export function facing(g, to = null) {
  const p = g.attributes.position, ix = g.index, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < ix.count; i += 3) {
    A.fromBufferAttribute(p, ix.getX(i)), B.fromBufferAttribute(p, ix.getX(i + 1)), C.fromBufferAttribute(p, ix.getX(i + 2));
    N.copy(B).sub(A).cross(C.clone().sub(A));
    sum += to ? N.dot(new THREE.Vector3(...to).sub(A)) : A.dot(N);
  }
  if (sum < 0) { for (let i = 0; i < ix.count; i += 3) { const b = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)), ix.setX(i + 2, b); } g.computeVertexNormals(); }
  return g;
}
/** A rounded outline w × h (corners r), `n` points a corner. */
export function outline(w, h, r, n = 3) {
  const out = [], q = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4);
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= n; i++) { const a = (a0 + i / n) * (Math.PI / 2); out.push([sx * (w / 2 - q) + Math.cos(a) * q, sy * (h / 2 - q) + Math.sin(a) * q]); }
  return out;
}
/** An outline [[x, y], …] made d deep along z, its edges rolled over by r. */
export function slab(shape, d, r = 0.004, steps = 2) {
  const cx = shape.reduce((s, p) => s + p[0], 0) / shape.length, cy = shape.reduce((s, p) => s + p[1], 0) / shape.length, rows = [];
  const ring = (inset, z) => rows.push(shape.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy) || 1, k = Math.max(0, 1 - inset / l); return [cx + (x - cx) * k, cy + (y - cy) * k, z]; }));
  for (let i = 0; i <= steps; i++) { const a = (i / steps) * (Math.PI / 2); ring(r * (1 - Math.sin(a)), -d / 2 + r * (1 - Math.cos(a))); }
  for (let i = steps; i >= 0; i--) { const a = (i / steps) * (Math.PI / 2); ring(r * (1 - Math.sin(a)), d / 2 - r * (1 - Math.cos(a))); }
  return facing(skinOver(rows, { ring: true, caps: true }));
}
export const rbox = (w, h, d, r = 0.006, n = 2) => (coarse && (n = 1), slab(outline(w, h, Math.max(r, 0.0015), n), d, Math.min(r, d / 2.2), n > 1 ? 2 : 1));
/** A bar along points: rx across and ry deep, or a function of how far along it is (0 … 1) → [rx, ry]. up: which way its depth lies. */
export function bar(pts, rx, ry = rx, { seg = 24, rad = 10, closed = false, up = [0, 0, 1], power = 1 } = {}) {
  if (coarse) (seg = Math.max(2, Math.round(seg * 0.8))), (rad = Math.min(6, rad));
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), rows = [], P = new THREE.Vector3(), T = new THREE.Vector3(), U = new THREE.Vector3(...up), X = new THREE.Vector3(), Y = new THREE.Vector3();
  const n = closed ? seg : seg + 1;
  for (let i = 0; i < n; i++) {
    const k = i / seg;
    curve.getPoint(k, P), curve.getTangent(k, T), X.crossVectors(T, U).normalize(), Y.crossVectors(X, T).normalize();
    const [a, b] = typeof rx === "function" ? rx(k) : [rx, ry];
    rows.push(Array.from({ length: rad }, (_, j) => { const t = (j / rad) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), q = power === 1 ? 1 : (Math.abs(c) ** (2 * power) + Math.abs(s) ** (2 * power)) ** (-1 / (2 * power)); return [P.x + X.x * c * a * q + Y.x * s * b * q, P.y + X.y * c * a * q + Y.y * s * b * q, P.z + X.z * c * a * q + Y.z * s * b * q]; }));
  }
  if (closed) rows.push(rows[0]);
  return facing(skinOver(rows, { ring: true, caps: !closed }));
}
/** A profile [[radius, along y], …] turned round y. */
export function turned(prof, seg = 20) {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-5), y)), seg);
  return facing(g);
}
/** A knob or a button standing on +z. */
export const knob = (r, h, seg = 16, e = 0.15) => turned([[0, 0], [r, 0], [r, h * (1 - e)], [r * (1 - e), h], [0, h]], seg).rotateX(Math.PI / 2);
export const ringOf = (r, t, seg = 28, rad = 8) => facing(new THREE.TorusGeometry(r, t, rad, seg));

const Q = new THREE.Quaternion(), E = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
/** Where a piece goes: at [x, y, z], turned [x, y, z] rad, sized. */
export const placed = (at = [0, 0, 0], turn = [0, 0, 0], size = 1) => new THREE.Matrix4().compose(P3.set(...at), Q.setFromEuler(E.set(...turn)), typeof size === "number" ? S3.setScalar(size) : S3.set(...size));

/** Pieces of one mesh. sky(x, y, z, nx, ny, nz): how much of the sky a corner sees (0 … 1). */
export function createKit(sky = () => 1) {
  const list = [];
  let base = null;
  const kit = {
    list,
    /** Everything added from here on stands in this frame too (a Matrix4, or null). */
    in: (m) => ((base = m), kit),
    /** g, in a surface (surface()), at a Matrix4; ao: how much of the sky it sees, times that. */
    add(g, mat, m = null, ao = 1) {
      const h = m || base ? g.clone() : g;
      if (m) h.applyMatrix4(m);
      if (base) h.applyMatrix4(base);
      list.push([h, surface(mat), ao]);
      return kit;
    },
    /** Stitches along points: short threads lying on a face that looks the way n does. */
    stitch(pts, color, n = [0, 1, 0], { step = 0.0085, long = 0.0052, wide = 0.0012, lift = 0.0008 } = {}) {
      const pos = [], idx = [], N = new THREE.Vector3(...n).normalize(), T = new THREE.Vector3(), X = new THREE.Vector3(), c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), L = c.getLength(), count = Math.min(400, Math.floor(L / step)), P = new THREE.Vector3();
      for (let i = 0; i < count; i++) {
        c.getPoint((i + 0.5) / count, P), c.getTangent((i + 0.5) / count, T), X.crossVectors(T, N).normalize().multiplyScalar(wide), T.multiplyScalar(long / 2), P.addScaledVector(N, lift);
        const o = pos.length / 3;
        pos.push(P.x - T.x - X.x * 0.5, P.y - T.y - X.y * 0.5, P.z - T.z - X.z * 0.5, P.x + X.x, P.y + X.y, P.z + X.z, P.x + T.x + X.x * 0.5, P.y + T.y + X.y * 0.5, P.z + T.z + X.z * 0.5, P.x - X.x, P.y - X.y, P.z - X.z);
        idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      if (!idx.length) return kit;
      const g = facing(geoOf(pos, idx), [pts[0][0] + n[0] * 9, pts[0][1] + n[1] * 9, pts[0][2] + n[2] * 9]);
      list.push([base ? g.applyMatrix4(base) : g, surface([color, "plain", 0.7, 0]), 1]);
      return kit;
    },
    get triangles() {
      return list.reduce((n, [g]) => n + (g.index ? g.index.count : g.attributes.position.count) / 3, 0);
    },
    /** One mesh's worth: each face laid out flat along the way it mostly looks, in meters, for its skin. */
    geometry() {
      let n = 0;
      for (const [g] of list) n += g.index ? g.index.count : g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), sk = new Float32Array(n * 4), uv = new Float32Array(n * 2), C = new THREE.Color();
      let o = 0;
      for (const [g, [color, skin, rough, metal], ao] of list) {
        const p = g.attributes.position, q = g.attributes.normal, ix = g.index, N = ix ? ix.count : p.count, glow = skin === "glow";
        C.set(color);
        for (let i = 0; i < N; i += 3) {
          const v = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k));
          let ax = 0, ay = 0, az = 0;
          for (const k of v) (ax += Math.abs(q.getX(k))), (ay += Math.abs(q.getY(k))), (az += Math.abs(q.getZ(k)));
          for (const k of v) {
            const x = p.getX(k), y = p.getY(k), z = p.getZ(k), nx = q.getX(k), ny = q.getY(k), nz = q.getZ(k);
            pos.set([x, y, z], o * 3), nor.set([nx, ny, nz], o * 3), col.set([C.r, C.g, C.b], o * 3);
            sk.set([rough, metal, glow ? 1 : Math.min(1, ao * sky(x, y, z, nx, ny, nz)), SKIN[skin] ?? 0], o * 4);
            uv.set(ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y], o * 2);
            o++;
          }
        }
      }
      const g = new THREE.BufferGeometry();
      for (const [k, a, s] of [["position", pos, 3], ["normal", nor, 3], ["color", col, 3], ["aSkin", sk, 4], ["aUv", uv, 2]]) g.setAttribute(k, new THREE.BufferAttribute(a, s));
      g.computeBoundingSphere();
      return g;
    },
  };
  return kit;
}
