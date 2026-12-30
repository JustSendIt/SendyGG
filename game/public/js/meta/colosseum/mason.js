// The Send Colosseum's mason (stadium.js): stone cut to a profile and carried round a line, a corner at a time, each face
// with its true normal, its length and height in meters (uv) and how near it lies to an edge, its foot and its top (aFace,
// for the wear of royale/solids.js); and the parts a Roman front is put together from: columns of the three orders, arches
// with their voussoirs and keystone, windows in their frames.
import * as THREE from "three";

const TAU = Math.PI * 2, col = new THREE.Color();
let read = null; // (the color `col` holds: a wall is hundreds of corners of the same one, and reading a color's name takes longer than the corner)
const tint = (c) => ((c !== read || typeof c !== "string") && (col.set(c), (read = c)), col);

/** A mesh, a face at a time. Each face says which way it looks (n): its winding follows. */
export function mesher() {
  const P = [], N = [], U = [], F = [], C = [], I = [];
  const M = {
    get faces() { return I.length / 3; },
    vert(p, n, u, f, c, k = 1) {
      P.push(p[0], p[1], p[2]), N.push(n[0], n[1], n[2]), U.push(u[0], u[1]), F.push(f[0], f[1], f[2]);
      tint(c), C.push(col.r * k, col.g * k, col.b * k);
      return P.length / 3 - 1;
    },
    /** Three corners in the order that shows them from n's side. */
    tri(a, b, c, n) {
      const A = a * 3, B = b * 3, D = c * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[D] - P[A], vy = P[D + 1] - P[A + 1], vz = P[D + 2] - P[A + 2];
      const d = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
      d < 0 ? I.push(a, c, b) : I.push(a, b, c);
    },
    /** A flat face: its corners round, its normal, its corner in the stone (u0, v0), shades by corner. */
    quad(a, b, c, d, n, color, { u0 = 0, v0 = 0, y = [9, 9, 9, 9], z = [9, 9, 9, 9], e = [0, 0, 0, 0], k = [1, 1, 1, 1] } = {}) {
      const w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]), uv = [[u0, v0], [u0 + w, v0], [u0 + w, v0 + h], [u0, v0 + h]];
      const i = [a, b, c, d].map((p, j) => M.vert(p, n, uv[j], [e[j], y[j], z[j]], color, k[j]));
      M.tri(i[0], i[1], i[2], n), M.tri(i[0], i[2], i[3], n);
    },
    /**
     * A profile carried along a line. prof: [[out, y, flag, color], …], seen from the left of its travel (up a face that looks
     * in, down one that looks out); flag 1: smooth there, 2: a worn edge. stops: [{ at(o, y) → point, n: [x, z] outward, u }].
     */
    sweep(prof, stops, { color = "#fff", v0 = 0, skip = null, shade = null, foot = null, head = null, flat = false } = {}) {
      const dirs = prof.slice(1).map((q, j) => { const p = prof[j], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l, l]; });
      let v = v0;
      for (let j = 0; j < dirs.length; j++) {
        const p = prof[j], q = prof[j + 1], [nx, ny, l] = dirs[j];
        if (l < 1e-5) continue;
        const mix = (o) => { if (!o) return [nx, ny]; const x = nx + o[0], y = ny + o[1], k = Math.hypot(x, y) || 1; return [x / k, y / k]; };
        const na = p[2] ? mix(dirs[j - 1]) : [nx, ny], nb = q[2] ? mix(dirs[j + 1]) : [nx, ny], c = q[3] ?? color, ea = p[2] === 2 ? 1 : 0, eb = q[2] === 2 ? 1 : 0;
        const y0 = foot ?? 0, y1 = head ?? 1e3;
        let last = null;
        for (let i = 0; i < stops.length; i++) {
          const s = stops[i], ka = shade?.(i, j, 0) ?? 1, kb = shade?.(i, j, 1) ?? 1, f = (e, y) => [e, foot == null ? 9 : Math.max(0, y - y0), head == null ? 9 : Math.max(0, y1 - y)];
          const a = M.vert(s.at(p[0], p[1]), [na[0] * s.n[0], na[1], na[0] * s.n[1]], [s.u, v], f(ea, p[1]), c, ka), b = M.vert(s.at(q[0], q[1]), [nb[0] * s.n[0], nb[1], nb[0] * s.n[1]], [s.u, v + l], f(eb, q[1]), c, kb);
          if (last && !(flat && i % 2 === 0) && !skip?.(i - 1, j)) { const n = [nx * s.n[0], ny, nx * s.n[1]]; M.tri(last[0], a, b, n), M.tri(last[0], b, last[1], n); }
          last = [a, b];
        }
        v += l;
      }
    },
    /** Turned stone: [[r, y, flag], …] from the top down, round (x, z); arc: the part of it that shows, flutes: how many round. */
    lathe(x, y0, z, prof, { seg = 20, color = "#fff", arc = TAU, from = 0, flutes = 0, deep = 0.06, k = null } = {}) {
      const n = flutes ? Math.round((flutes * arc) / TAU) * 4 : seg, top = prof[0][1], stops = [];
      for (let i = 0; i <= n; i++) {
        const a = from + (i / n) * arc, c = Math.sin(a), s = Math.cos(a), cut = flutes && i % 4 ? 1 - deep * (i % 4 === 2 ? 1 : 0.72) : 1;
        stops.push({ at: (r, y) => { const R = prof.fl && y > prof.fl[0] && y < prof.fl[1] ? r * cut : r; return [x + c * R, y0 + y, z + s * R]; }, n: [c, s], u: (a * (prof.r ?? 0.4)) });
      }
      M.sweep(prof, stops, { color, foot: y0, head: y0 + top, shade: k });
    },
    /** A stone block, its edges cut: middle of its foot (x, y, z), size, turned ry. */
    block(x, y, z, w, h, d, color, { ry = 0, r = 0.03, bottom = false, u0 = 0, v0 = 0, k = 1 } = {}) {
      const c = Math.cos(ry), s = Math.sin(ry), a = w / 2, b = d / 2, T = (u, v, o) => [x + u * c + o * s, y + v, z - u * s + o * c], R = (n) => [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
      const S = [[[-1, -1], [1, -1], [0, 0, -1], w], [[1, -1], [1, 1], [1, 0, 0], d], [[1, 1], [-1, 1], [0, 0, 1], w], [[-1, 1], [-1, -1], [-1, 0, 0], d]];
      for (const [p, q, n, l] of S) {
        const m = r / l, A = [p[0] * a, p[1] * b], B = [q[0] * a, q[1] * b], L = (t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t], g = (t, v) => { const [i, j] = L(t); return T(i, v, j); };
        const g0 = g(m, 0), g1 = g(1 - m, 0), g2 = g(1 - m, h - r), g3 = g(m, h - r), nn = R(n);
        M.quad(g0, g1, g2, g3, nn, color, { u0, v0, y: [0, 0, h, h], z: [h, h, 0, 0], k: [k, k, k, k] });
        // (the cut along its top, then down its corner)
        const i = [L(m), L(1 - m)].map(([X, Z]) => T(X - n[0] * r, h, Z - n[2] * r)), up = R([n[0] * 0.7, 0.7, n[2] * 0.7]);
        M.quad(g3, g2, i[1], i[0], up, color, { e: [1, 1, 1, 1], u0, v0: v0 + h, k: [k, k, k, k] });
        const q2 = S[(S.findIndex((o) => o[0] === p) + 1) % 4], n2 = q2[2], [cx, cz] = [q[0] * a, q[1] * b], e0 = [cx - n2[0] * r, cz - n2[2] * r], e1 = [cx - n[0] * r, cz - n[2] * r], cn = R([(n[0] + n2[0]) * 0.7, 0, (n[2] + n2[2]) * 0.7]);
        M.quad(T(e0[0], 0, e0[1]), T(e1[0], 0, e1[1]), T(e1[0], h - r, e1[1]), T(e0[0], h - r, e0[1]), cn, color, { e: [1, 1, 1, 1], y: [0, 0, h, h], z: [h, h, 0, 0], u0, v0, k: [k, k, k, k] });
      }
      const t = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => T(i * (a - r), h, j * (b - r)));
      M.quad(...t, [0, 1, 0], color, { u0, v0, k: [k, k, k, k] });
      if (bottom) M.quad(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => T(i * a, 0, j * b)), [0, -1, 0], color, { u0, v0, k: [k * 0.7, k * 0.7, k * 0.7, k * 0.7] });
    },
    /** A flat shape in the wall's own plane (x across, y up, looking +z), at z; holes and curves as THREE.Shape has them. */
    plate(shape, z, color, { curve = 14, back = false, foot = 0, head = null, x0 = 0, y0 = 0, k = 1 } = {}) {
      const g = new THREE.ShapeGeometry(shape, curve), p = g.attributes.position, n = [0, 0, back ? -1 : 1], id = [];
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); id.push(M.vert([p.getX(i) + x0, y + y0, z], n, [p.getX(i), y], [0, Math.max(0, y - foot), head == null ? 9 : Math.max(0, head - y)], color, k)); }
      for (let i = 0; i < g.index.count; i += 3) M.tri(id[g.index.getX(i)], id[g.index.getX(i + 1)], id[g.index.getX(i + 2)], n);
      g.dispose();
    },
    /** Another geometry taken in (a turned leaf, a statue): its own colors, or this one. */
    take(g, color, mat = null) {
      const q = mat ? new THREE.BufferGeometry().copy(g).applyMatrix4(mat) : g, p = q.attributes.position, n = q.attributes.normal, u = q.attributes.uv, c = q.attributes.color, f = q.attributes.aFace, o = P.length / 3;
      const own = c && !color, { r, g: green, b } = tint(color ?? "#fff");
      for (let i = 0; i < p.count; i++) {
        P.push(p.getX(i), p.getY(i), p.getZ(i)), N.push(n.getX(i), n.getY(i), n.getZ(i));
        u ? U.push(u.getX(i), u.getY(i)) : U.push(p.getX(i), p.getY(i));
        f ? F.push(f.getX(i), f.getY(i), f.getZ(i)) : F.push(0, 9, 9);
        own ? C.push(c.getX(i), c.getY(i), c.getZ(i)) : C.push(r, green, b);
      }
      const x = q.index;
      for (let i = 0; i < (x ? x.count : p.count); i++) I.push(o + (x ? x.getX(i) : i));
      if (mat) q.dispose();
    },
    geo() {
      const g = new THREE.BufferGeometry();
      for (const [k, a, n] of [["position", P, 3], ["normal", N, 3], ["uv", U, 2], ["aFace", F, 3], ["color", C, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
      g.setIndex(I), g.computeBoundingSphere(), g.computeBoundingBox();
      return g;
    },
  };
  return M;
}

/** A profile with each flagged corner ([o, y, r]) cut: a worn edge r wide, the plain face starting 3r on. */
export function cut(prof) {
  const out = [];
  for (let i = 0; i < prof.length; i++) {
    const [o, y, r, c] = prof[i], a = prof[i - 1], b = prof[i + 1];
    if (!r || !a || !b) { out.push([o, y, 0, c]); continue; }
    const la = Math.hypot(a[0] - o, a[1] - y), lb = Math.hypot(b[0] - o, b[1] - y), at = (q, l, d) => [o + ((q[0] - o) / l) * d, y + ((q[1] - y) / l) * d];
    if (la > r * 4.2) out.push([...at(a, la, r * 4), 0, c]);
    out.push([...at(a, la, Math.min(r, la * 0.45)), 2, c], [...at(b, lb, Math.min(r, lb * 0.45)), 2, b[3] ?? c]);
    if (lb > r * 4.2) out.push([...at(b, lb, r * 4), 0, b[3] ?? c]);
  }
  return out;
}

/** An entablature's profile from its top edge down (what looks out): cornice, bed mold, frieze, architrave in three bands. h: all of it, o: how far the cornice stands out. */
export function entablature(y, h, o) {
  const p = (a, b, f = 0) => [a * o, y + b * h, f];
  return [p(-0.4, 1.0), p(0.97, 0.985), p(1, 0.97, 2), p(1, 0.94, 0), p(0.96, 0.9, 1), p(0.86, 0.865, 1), p(0.82, 0.85), p(0.8, 0.85), p(0.8, 0.77, 0), p(0.46, 0.75), p(0.46, 0.67), p(0.4, 0.65, 1), p(0.3, 0.62, 1), p(0.2, 0.6), p(0.12, 0.6), p(0.12, 0.36),
    p(0.24, 0.355), p(0.24, 0.325, 2), p(0.18, 0.31), p(0.15, 0.31), p(0.15, 0.2), p(0.11, 0.195), p(0.11, 0.095), p(0.07, 0.09), p(0.07, 0), p(-0.3, 0)];
}

/** An Attic base, or a plain one, from the top down: [r, y]. */
const BASE = (r, k = 1) => [[r * 1.02, 0.36 * k], [r * 1.12, 0.35 * k, 1], [r * 1.18, 0.32 * k, 1], [r * 1.12, 0.29 * k, 1], [r * 1.05, 0.28 * k], [r * 1.05, 0.25 * k, 1], [r * 1.12, 0.21 * k, 1], [r * 1.24, 0.2 * k], [r * 1.32, 0.18 * k, 1], [r * 1.36, 0.145 * k, 1], [r * 1.32, 0.11 * k, 1], [r * 1.24, 0.1 * k]];

/**
 * A column of an order ("tuscan", "ionic", "corinthian"), h high, r at its foot, its middle at (0, 0) and its face to +z.
 * half: only the part that stands out of a wall.
 */
export function column(M, order, h, r, { color = "#efe6d3", shaft = null, half = true, low = false } = {}) {
  const arc = half ? Math.PI : TAU, from = half ? -Math.PI / 2 : 0, seg = low ? 8 : half ? 14 : 26, hc = { tuscan: 0.42, ionic: 0.46, corinthian: 1.0 }[order] * (r / 0.36), b = 0.36, top = r * 0.86, c2 = shaft ?? color;
  M.block(0, 0, 0, r * 2.75, 0.1, r * 2.75, color, { r: 0.012 });
  M.lathe(0, 0, 0, low ? [[r * 1.02, b], [r * 1.3, 0.1]] : BASE(r), { seg, arc, from, color });
  // its shaft: it swells a little below the middle, and narrows to the neck
  const y1 = h - hc, sh = [], n = low ? 3 : 7;
  for (let i = n; i >= 0; i--) { const t = i / n; sh.push([r * (1 - 0.14 * t * t * (0.6 + 0.4 * t)), b + 0.06 + (y1 - b - 0.06) * t, 1]); }
  sh.push([r * 1.04, b + 0.03], [r * 1.04, b]), sh[0][2] = 0, (sh.r = r), (sh.fl = order === "tuscan" ? null : [b + 0.12, y1 - 0.02]);
  M.lathe(0, 0, 0, sh, { seg, arc, from, color: c2, flutes: order === "tuscan" || low ? 0 : 20, deep: 0.075 });
  if (order === "tuscan") {
    M.lathe(0, y1, 0, [[top * 1.34, hc * 0.72], [top * 1.32, hc * 0.62, 1], [top * 1.2, hc * 0.5, 1], [top * 1.04, hc * 0.43], [top * 1.04, hc * 0.34], [top, hc * 0.33], [top, hc * 0.12], [top * 1.09, hc * 0.1, 1], [top * 1.09, hc * 0.04, 1], [top, hc * 0.01]], { seg, arc, from, color });
    M.block(0, h - hc * 0.28, 0, top * 2.85, hc * 0.28, top * 2.85, color, { r: 0.015, bottom: true });
  } else if (order === "ionic") {
    M.lathe(0, y1, 0, [[top * 1.28, hc * 0.62], [top * 1.24, hc * 0.45, 1], [top * 1.08, hc * 0.3, 1], [top * 1.04, hc * 0.2], [top * 1.06, hc * 0.12, 1], [top, hc * 0.05]], { seg, arc, from, color });
    // its scrolls, wound in from the band between them
    const y = y1 + hc * 0.36, R = hc * 0.42;
    M.block(0, y1 + hc * 0.56, 0, top * 2.5, hc * 0.24, top * 2.24, color, { r: 0.02, bottom: true });
    for (const s of [-1, 1]) for (const f of half ? [1] : [1, -1]) {
      const x = s * top * 1.16, z = f * top * 1.0;
      M.take(new THREE.CylinderGeometry(R * 0.86, R * 0.86, top * 0.5, low ? 10 : 20).rotateX(Math.PI / 2), color, new THREE.Matrix4().makeTranslation(x, y, z - f * 0.06));
      if (!low) {
        const pts = [];
        for (let i = 0; i <= 44; i++) { const t = i / 44, a = Math.PI / 2 + -s * t * TAU * 2.35, q = R * 0.95 * (1 - t) ** 0.85 + R * 0.08; pts.push(new THREE.Vector3(x + Math.cos(a) * q, y + Math.sin(a) * q, z + f * (top * 0.25 - 0.05))); }
        M.take(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, R * 0.1, 5), color), M.take(new THREE.SphereGeometry(R * 0.2, 10, 6), color, new THREE.Matrix4().makeTranslation(x, y, z + f * (top * 0.25 - 0.05)));
      }
    }
    M.block(0, h - hc * 0.2, 0, top * 2.7, hc * 0.2, top * 2.5, color, { r: 0.018, bottom: true });
  } else {
    M.lathe(0, y1, 0, [[top * 1.36, hc * 0.86], [top * 1.18, hc * 0.7, 1], [top * 0.99, hc * 0.35, 1], [top * 0.96, hc * 0.1], [top * 1.08, hc * 0.08, 1], [top * 1.08, hc * 0.03, 1], [top, 0]], { seg, arc, from, color });
    // two rows of leaves, each curling over at its tip, and a stalk to every corner
    const leaf = (a, y0, H, w, out) => {
      const nU = low ? 2 : 4, nV = low ? 3 : 6, G = [], c = Math.sin(a), s = Math.cos(a), rAt = (t) => top * (0.99 + 0.2 * t) + 0.012 + out * Math.max(0, t - 0.55) ** 1.6 * 3.4;
      for (let v = 0; v <= nV; v++) for (let u = 0; u <= nU; u++) {
        const t = v / nV, q = u / nU - 0.5, tip = t > 0.86 ? (t - 0.86) * 1.3 : 0, wd = w * (0.72 + 0.62 * Math.sin(t * 2.5)) * (1 - 0.55 * t * t) * (1 - 0.16 * (v % 2)), rr = rAt(t) + 0.05 * w * Math.cos(q * TAU) - Math.abs(q) * 0.09 * w, sx = q * wd;
        G.push([c * rr + s * sx, y1 + y0 + H * (t - tip), s * rr - c * sx]);
      }
      const N = [c, 0.25, s], id = G.map((p, i) => M.vert(p, [c + s * ((i % (nU + 1)) / nU - 0.5) * 1.1, 0.25, s - c * ((i % (nU + 1)) / nU - 0.5) * 1.1], [p[0] * 1.3, p[1]], [0, 9, 9], color, 0.8 + 0.3 * Math.floor(i / (nU + 1)) / nV));
      for (let v = 0; v < nV; v++) for (let u = 0; u < nU; u++) { const i = v * (nU + 1) + u; M.tri(id[i], id[i + 1], id[i + nU + 2], N), M.tri(id[i], id[i + nU + 2], id[i + nU + 1], N); }
    };
    const k = 8, w = top * 0.78;
    for (let i = 0; i < k; i++) { const a = (i / k) * TAU, b2 = a + Math.PI / k; if (!half || Math.cos(a) > -0.05) leaf(a, hc * 0.08, hc * 0.4, w, 0.2 * hc); if (!half || Math.cos(b2) > -0.05) leaf(b2, hc * 0.3, hc * 0.42, w, 0.24 * hc); }
    for (const [i, j] of [[-1, 1], [1, 1], ...(half ? [] : [[-1, -1], [1, -1]])]) {
      const q = Math.SQRT1_2, at = (d, y) => new THREE.Vector3(i * q * d, y1 + hc * y, j * q * d);
      M.take(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([at(top * 1.0, 0.42), at(top * 1.14, 0.62), at(top * 1.48, 0.8), at(top * 1.62, 0.76), at(top * 1.54, 0.68), at(top * 1.46, 0.74)]), low ? 6 : 14, 0.05 * hc, 5), color);
    }
    // its top, hollowed on every side, a flower in the middle
    const s = new THREE.Shape(), A = top * 1.62;
    s.moveTo(-A, -A * 0.9), s.quadraticCurveTo(0, -A * 0.62, A, -A * 0.9), s.lineTo(A * 0.9, A * -1 + A * 0.1), s.quadraticCurveTo(A * 0.62, 0, A * 0.9, A * 0.9), s.quadraticCurveTo(0, A * 0.62, -A * 0.9, A * 0.9), s.quadraticCurveTo(-A * 0.62, 0, -A * 0.9, -A * 0.9);
    M.take(new THREE.ExtrudeGeometry(s, { depth: hc * 0.12, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, h - hc * 0.14, 0), color);
    M.take(new THREE.SphereGeometry(hc * 0.09, 8, 6).scale(1.2, 1, 0.6), color, new THREE.Matrix4().makeTranslation(0, h - hc * 0.08, A * 0.68));
  }
}

/** An arch in a wall that looks +z: its ring of cut stones and their key, the soffit through the wall, the molding it springs from. */
export function arch(M, r, spring, { ring = 0.5, deep = 1.6, n = 13, out = 0.07, color = "#e6d8bd", inner = "#cdbb98", low = false, y0 = 0, key = true, dark = 0.35 } = {}) {
  const mid = (n - 1) / 2;
  for (let i = 0; i < n; i++) {
    const g = 0.0045, a0 = Math.PI * (i / n) + g, a1 = Math.PI * ((i + 1) / n) - g, K = key && i === mid, r0 = r - (K ? 0.05 : 0), r1 = r + ring + (K ? 0.2 : 0), z = out + (K ? 0.09 : 0), tone = 0.9 + 0.17 * Math.abs(Math.sin(i * 7.3 + r));
    const at = (a, R, d) => [Math.cos(a) * R, spring + Math.sin(a) * R, d], P = [at(a0, r0, z), at(a1, r0, z), at(a1, r1, z), at(a0, r1, z)], B = P.map(([x, y]) => [x, y, 0]), k = [tone, tone, tone, tone], m = low ? 1 : 2;
    const c0 = (a0 + a1) / 2;
    // its face (in two, to follow the curve)
    for (let j = 0; j < m; j++) { const p = a0 + ((a1 - a0) * j) / m, q = a0 + ((a1 - a0) * (j + 1)) / m; M.quad(at(p, r0, z), at(q, r0, z), at(q, r1, z), at(p, r1, z), [0, 0, 1], color, { u0: i * 0.7, v0: 0, k }); }
    M.quad(P[3], P[2], B[2], B[3], [Math.cos(c0), Math.sin(c0), 0], color, { k, e: [1, 1, 0, 0] });
    if (K) M.quad(P[0], P[1], B[1], B[0], [-Math.cos(c0), -Math.sin(c0), 0], color, { k });
    if (!low) for (const [p, q, a, s] of [[P[0], P[3], a0, 1], [P[1], P[2], a1, -1]]) M.quad(p, q, [q[0], q[1], 0], [p[0], p[1], 0], [Math.sin(a) * s, -Math.cos(a) * s, 0], color, { k: [0.6, 0.6, 0.45, 0.45] });
  }
  // through the wall: the jambs and the vault, darker as they go in
  const seg = low ? 8 : 18, stops = (d) => { const L = []; L.push([-r, y0, d]), L.push([-r, spring, d]); for (let i = 1; i <= seg; i++) { const a = Math.PI * (1 - i / seg); L.push([Math.cos(a) * r, spring + Math.sin(a) * r, d]); } L.push([r, y0, d]); return L; };
  const A = stops(out), B = stops(-deep);
  let v = 0;
  for (let i = 0; i < A.length - 1; i++) {
    const a = A[i], b = A[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), s = i > 0 && i < A.length - 2, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, n1 = s ? [-mx / r, (spring - my) / r, 0] : [i ? -1 : 1, 0, 0];
    M.quad(a, B[i], B[i + 1], b, n1, inner, { u0: 0, v0: v, k: [1, dark, dark, 1], y: s ? [9, 9, 9, 9] : [a[1] - y0, a[1] - y0, b[1] - y0, b[1] - y0] }), (v += l);
  }
  for (const s of [-1, 1]) {
    M.block(s * (r + 0.42), spring - 0.26, out * 0.5 - 0.02, 1.0, 0.1, 0.3, color, { r: 0.015, bottom: true }), M.block(s * (r + 0.42), spring - 0.16, out * 0.5, 1.08, 0.14, 0.4, color, { r: 0.02, bottom: true });
    M.block(s * (r - 0.03), spring - 0.2, -deep / 2, 0.16, 0.16, deep, color, { r: 0.015, bottom: true, k: 0.6 });
  }
}
