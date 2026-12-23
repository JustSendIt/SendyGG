// The Crystal Palace's touch on every place of Send Royale's island (UNIVERSE.md §4 "Send Royale"): a city's glazed
// pavilion (a mosaic floor flush with its plaza, fluted columns, an iron-and-crystal dome, a chandelier over its chest), a
// town's crystal lantern, a landmark's crystal obelisk. Nothing here reaches past the posts map.js stands for them.
//
//   grace(kind, { phone }) → [[finish, geometry], …]   finish: stone | gold | glow (solids.js) | crystal, in the feature's own frame
import * as THREE from "three";
import { PAVILION } from "./map.js";
import { dresser } from "./poi-dress.js";
import { faced } from "./solids.js";

const PI = Math.PI, TAU = PI * 2, STONE = "#f1eee6", GOLD = "#e2b65a", PEARL = "#f1ecff", LIME = "#c6f000", GREEN = "#137a35", CREAM = "#e6dfcf";

/** A shaft cut with flutes, swelling a little on its way up. */
function shaft(r, y0, y1, flutes = 16, fine = 4) {
  const g = new THREE.CylinderGeometry(1, 1, 1, flutes * fine, fine > 2 ? 8 : 4, true), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const v = P.getY(i) + 0.5, a = Math.atan2(P.getZ(i), P.getX(i)), end = Math.min(1, Math.min(v, 1 - v) * 14), R = r * (1 - 0.16 * v * v) * (1 - 0.085 * end * Math.abs(Math.cos((a * flutes) / 2)) ** 0.7);
    P.setXYZ(i, Math.cos(a) * R, y0 + v * (y1 - y0), Math.sin(a) * R);
  }
  g.computeVertexNormals();
  return faced(g, { y0: 0 });
}
/** A floor of small stones laid in rings, colored by (ring, stone, radius), flush with what it lies in; between the
 *  middle and 5.4 m the rings bend into an eight-pointed star, so its edges run clean. */
function mosaic(R, colorOf, step = 0.36) {
  const P = [], N = [], C = [], c = new THREE.Color(), rings = Math.round(R / step);
  const at = (d, a) => { const w = Math.max(0, Math.min((d - 0.8) / 2.6, (5.4 - d) / 1.5, 1)), r = d * (1 + 0.17 * w * (1 - 4 * Math.abs((((a / TAU) * 8 + 8) % 1) - 0.5))); return [Math.cos(a) * r, 0.03 - (d > R - 0.02 ? 0.05 : 0), Math.sin(a) * r]; };
  let was = 16; // (stones in the ring inside this one: where a ring has twice as many, it meets the straight edges of those)
  for (let k = 0; k < rings; k++) {
    const r0 = (k / rings) * R, r1 = ((k + 1) / rings) * R, n = 16 * 2 ** Math.max(0, Math.round(Math.log2((Math.PI * (r0 + r1)) / step / 16)));
    const inner = (i) => { const q = (i * was) / n, j = Math.floor(q), A = at(r0, (j / was) * TAU), B = at(r0, ((j + 1) / was) * TAU); return A.map((v, m) => v + (B[m] - v) * (q - j)); };
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU, q = ((k * 73 + i * 151) % 97) / 97, p0 = inner(i), p1 = inner(i + 1), o0 = at(r1, a0), o1 = at(r1, a1);
      c.set(colorOf(k, i, (r0 + r1) / 2)).multiplyScalar(0.86 + 0.2 * q);
      P.push(...p0, ...o1, ...o0, ...p0, ...p1, ...o1);
      for (let j = 0; j < 6; j++) N.push(0, 1, 0), c.toArray(C, C.length);
    }
    was = n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
  return faced(g, { y0: -9 });
}

const MAKE = {
  pavilion(D, phone) {
    const { n, r, h } = PAVILION, top = h + 0.55, dome = (t, k = 1) => [Math.cos(t) * (r + 0.12) * k, top + Math.sin(t) * (r + 0.1) * 0.7 * k];
    D.parts.push(["stone", mosaic(r + 1.3, (k, i, d) => (d > r + 0.95 ? GOLD : d > r + 0.55 ? GREEN : d > 5.7 && d < 6.05 ? LIME : d > 5.4 ? CREAM : d > 4.35 ? ((k + i) % 7 ? CREAM : "#d3c9b4") : d > 4.0 ? GOLD : d > 2.75 ? GREEN : d > 2.25 ? LIME : d > 0.75 ? CREAM : GOLD), phone ? 0.42 : 0.26)]);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + PI / n, x = Math.cos(a) * r, z = Math.sin(a) * r;
      D.turn("stone", STONE, [x, 0, z], [[0.34, 0], [0.34, 0.16], [0.31, 0.2], [0.33, 0.26], [0.33, 0.32], [0.27, 0.37], [0.29, 0.43], [0.26, 0.48]], { seg: 28 }), D.turn("gold", GOLD, [x, 0, z], [[0.265, 0.47], [0.29, 0.5], [0.265, 0.53]], { seg: 28 });
      D.put("stone", STONE, shaft(0.255, 0.52, h - 0.62, phone ? 10 : 16, phone ? 2 : 4), [x, 0, z]);
      D.turn("gold", GOLD, [x, h - 0.64, z], [[0.22, 0], [0.25, 0.03], [0.22, 0.07], [0.23, 0.2], [0.29, 0.36], [0.4, 0.48], [0.38, 0.52]], { seg: 28 });
      for (let j = 0; j < (phone ? 4 : 8); j++) { const b = (j / (phone ? 4 : 8)) * TAU, c = Math.cos(b), s = Math.sin(b); D.tube("gold", GOLD, [[x + c * 0.23, h - 0.55, z + s * 0.23], [x + c * 0.29, h - 0.36, z + s * 0.29], [x + c * 0.39, h - 0.22, z + s * 0.39], [x + c * 0.42, h - 0.3, z + s * 0.42]], 0.028, { sides: 5, n: 7 }); } // (its leaves)
      D.box("stone", STONE, [x, h - 0.06, z], [0.86, 0.12, 0.86], { r: 0.03, rot: [0, -a, 0] });
      // an arch of ironwork to the next column
      const a1 = a + TAU / n, line = [], low = []; for (let i = 0; i <= 14; i++) { const u = i / 14, b = a + (a1 - a) * u, R = r / Math.cos(b - (a + a1) / 2) * Math.cos(PI / n), y = h - 0.05 - 1.15 * (1 - Math.sin(u * PI) ** 0.55); line.push([Math.cos(b) * R, y, Math.sin(b) * R]), low.push([Math.cos(b) * R, y - 0.2, Math.sin(b) * R]); }
      D.tube("gold", GOLD, line, 0.045, { sides: 7, n: 24 }), D.tube("gold", GOLD, low.slice(1, -1), 0.028, { sides: 6, n: 20 });
      for (let i = 2; i < 13; i += phone ? 3 : 1) D.tube("gold", GOLD, [line[i], low[i]], 0.016, { sides: 5 });
    }
    // the ring beam: moldings, teeth under it, a crest of finials on it
    D.turn("stone", STONE, [0, h, 0], [[r - 0.34, 0], [r + 0.34, 0], [r + 0.34, 0.12], [r + 0.42, 0.18], [r + 0.42, 0.36], [r + 0.58, 0.46], [r + 0.58, 0.55], [r - 0.3, 0.57], [r - 0.34, 0]], { seg: phone ? 48 : 96 });
    D.turn("gold", GOLD, [0, h + 0.24, 0], [[r + 0.42, 0], [r + 0.46, 0.02], [r + 0.46, 0.06], [r + 0.42, 0.08]], { seg: phone ? 48 : 96 });
    for (let k = 0; k < 96; k += phone ? 3 : 1) { const a = (k / 96) * TAU; D.box("stone", STONE, [Math.cos(a) * (r + 0.45), h + 0.4, Math.sin(a) * (r + 0.45)], [0.13, 0.08, 0.2], { r: 0.01, seg: 1, rot: [0, -a, 0] }); if (phone || k % 2) continue; D.turn("gold", GOLD, [Math.cos(a) * (r + 0.46), top, Math.sin(a) * (r + 0.46)], [[0.05, 0], [0.025, 0.06], [0.055, 0.14], [0.02, 0.22], [0.012, 0.32], [0, 0.4]], { seg: 8 }); }
    // the dome: panes of crystal between ribs and hoops, a lantern on its crown
    D.put("crystal", PEARL, new THREE.SphereGeometry(1, 48, 12, 0, TAU, 0, PI / 2 - 0.12).scale(r + 0.1, (r + 0.1) * 0.7, r + 0.1), [0, top, 0]);
    for (let k = 0; k < 24; k += phone ? 3 : 1) { const a = (k / 24) * TAU, line = []; for (let i = 0; i <= 12; i++) { const [q, y] = dome((i / 12) * (PI / 2 - 0.13)); line.push([Math.cos(a) * q, y, Math.sin(a) * q]); } D.tube("gold", GOLD, line, k % 3 ? 0.034 : 0.07, { sides: 6, n: 14 }); }
    for (const [t, w] of [[0.02, 0.08], [0.32, 0.035], [0.62, 0.035], [0.9, 0.05], [1.18, 0.035]]) { const [q, y] = dome(t); D.turn("gold", GOLD, [0, y, 0], [[q - w, 0], [q, -w], [q + w, 0], [q, w], [q - w, 0]], { seg: phone ? 40 : 72 }); }
    const [, y] = dome(PI / 2 - 0.13);
    D.turn("gold", GOLD, [0, y - 0.05, 0], [[1.02, 0], [1.02, 0.12], [0.86, 0.2], [0.82, 0.26]], { seg: 40 }), D.turn("gold", GOLD, [0, y + 1.1, 0], [[0.84, 0], [0.92, 0.05], [0.84, 0.14], [0.5, 0.42], [0.16, 0.66], [0.1, 0.8], [0, 0.82]], { seg: 32 });
    D.turn("crystal", PEARL, [0, y + 0.16, 0], [[0.76, 0], [0.76, 0.96]], { seg: 12 });
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; D.tube("gold", GOLD, [[Math.cos(a) * 0.78, y + 0.15, Math.sin(a) * 0.78], [Math.cos(a) * 0.78, y + 1.15, Math.sin(a) * 0.78]], 0.028, { sides: 6 }); }
    D.put("crystal", PEARL, new THREE.OctahedronGeometry(0.42).scale(1, 1.7, 1), [0, y + 2.55, 0]);
    // the chandelier over the chest
    D.tube("gold", GOLD, [[0, y, 0], [0, 4.7, 0]], 0.03, { sides: 6 });
    for (const [q, yy, m] of [[1.15, 4.4, 12], [0.6, 4.75, 6]]) {
      D.turn("gold", GOLD, [0, yy, 0], [[q - 0.035, 0], [q, -0.045], [q + 0.035, 0], [q, 0.045], [q - 0.035, 0]], { seg: 48 });
      for (let k = 0; k < m; k++) { const a = (k / m) * TAU, x = Math.cos(a) * q, z = Math.sin(a) * q; D.turn("stone", "#fff8e6", [x, yy + 0.04, z], [[0.03, 0], [0.028, 0.16], [0, 0.17]], { seg: 8 }), D.ball("glow", "#ffdf9c", [x, yy + 0.26, z], [0.032, 0.06, 0.032], { seg: 8 }), D.put("crystal", PEARL, new THREE.OctahedronGeometry(0.055).scale(1, 1.9, 1), [x, yy - 0.17, z]); if (k % 3 === 0) D.tube("gold", GOLD, [[x, yy, z], [x * 0.5, yy + 0.35, z * 0.5], [0, yy + 0.75, 0]], 0.016, { sides: 5, n: 6 }); }
    }
    D.put("crystal", PEARL, new THREE.OctahedronGeometry(0.2).scale(1, 1.7, 1), [0, 4.0, 0]);
  },
  lantern(D) {
    D.turn("stone", STONE, [0, 0, 0], [[0.44, 0], [0.44, 0.1], [0.36, 0.14], [0.36, 0.6], [0.41, 0.66], [0.41, 0.74], [0.24, 0.82]], { seg: 8 }), D.turn("gold", GOLD, [0, 0.8, 0], [[0.23, 0], [0.24, 0.04], [0.15, 0.12], [0.17, 0.2], [0.11, 0.28]], { seg: 24 });
    D.put("gold", GOLD, shaft(0.1, 1.05, 3.55, 10)), D.turn("gold", GOLD, [0, 3.5, 0], [[0.085, 0], [0.14, 0.05], [0.09, 0.12], [0.1, 0.2], [0.34, 0.3], [0.36, 0.36], [0.3, 0.4]], { seg: 24 });
    for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU, c = Math.cos(a), s = Math.sin(a), at = (q, y) => [c * q, y, s * q]; D.tube("gold", GOLD, [at(0.09, 2.9), at(0.34, 3.05), at(0.52, 3.3), at(0.42, 3.48), at(0.33, 3.36), at(0.4, 3.28)], 0.022, { sides: 6, n: 16 }); D.put("crystal", PEARL, new THREE.OctahedronGeometry(0.05).scale(1, 1.8, 1), at(0.5, 3.12)); }
    D.turn("crystal", PEARL, [0, 3.9, 0], [[0.29, 0], [0.36, 0.42], [0.3, 0.72]], { seg: 6 }), D.ball("glow", "#ffe2ae", [0, 4.24, 0], [0.09, 0.16, 0.09], { seg: 12 });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU, at = (q, y) => [Math.cos(a) * q, y, Math.sin(a) * q]; D.tube("gold", GOLD, [at(0.3, 3.9), at(0.37, 4.32), at(0.31, 4.62)], 0.018, { straight: true, sides: 6, n: 4 }); }
    D.turn("gold", GOLD, [0, 4.6, 0], [[0.3, 0], [0.4, 0.03], [0.38, 0.08], [0.2, 0.2], [0.09, 0.36], [0.05, 0.42], [0.08, 0.5], [0.03, 0.58], [0, 0.6]], { seg: 24 }), D.put("crystal", PEARL, new THREE.OctahedronGeometry(0.12).scale(1, 1.7, 1), [0, 5.38, 0]);
  },
  obelisk(D) {
    for (const [w, y, t] of [[1.6, 0, 0.3], [1.42, 0.3, 0.12], [1.26, 0.42, 0.95], [1.42, 1.37, 0.14]]) D.box("stone", STONE, [0, y + t / 2, 0], [w, t, w], { r: 0.035, seg: 3 });
    D.box("gold", GOLD, [0, 0.45, 0], [1.31, 0.05, 1.31], { r: 0.015 }), D.box("gold", GOLD, [0, 1.35, 0], [1.31, 0.05, 1.31], { r: 0.015 });
    for (let k = 0; k < 4; k++) { const a = (k * PI) / 2, c = Math.cos(a), s = Math.sin(a); D.box("gold", GOLD, [c * 0.635, 0.9, s * 0.635], [0.03, 0.62, 0.86], { r: 0.012, rot: [0, -a, 0] }), D.box("stone", GREEN, [c * 0.65, 0.9, s * 0.65], [0.02, 0.54, 0.78], { r: 0.008, rot: [0, -a, 0] }), D.put("stone", LIME, new THREE.OctahedronGeometry(0.17).scale(0.16, 1.25, 1), [c * 0.665, 0.9, s * 0.665], [0, -a, 0]); }
    const w0 = 0.52, w1 = 0.29, y0 = 1.5, y1 = 7.9, tip = 8.7;
    D.put("crystal", PEARL, new THREE.CylinderGeometry(w1 * Math.SQRT2, w0 * Math.SQRT2, y1 - y0, 4, 6).toNonIndexed().rotateY(PI / 4), [0, (y0 + y1) / 2, 0]);
    for (const [x, z] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) D.tube("gold", GOLD, [[x * w0, y0, z * w0], [x * w1, y1, z * w1]], 0.03, { sides: 7 });
    for (const t of [0.02, 0.34, 0.66, 0.985]) { const w = (w0 + (w1 - w0) * t) * 2 + 0.05; D.box("gold", GOLD, [0, y0 + (y1 - y0) * t, 0], [w, 0.07, w], { r: 0.02 }); }
    const cap = new THREE.CylinderGeometry(0.001, (w1 + 0.03) * Math.SQRT2, tip - y1, 4, 1).toNonIndexed().rotateY(PI / 4); cap.computeVertexNormals(), D.put("gold", GOLD, cap, [0, (y1 + tip) / 2 + 0.02, 0]);
  },
};
/** A feature's parts, each in its finish. */
export function grace(kind, { phone = false } = {}) {
  const D = dresser({ boxes: [], posts: [], marks: { shapes: [], pads: [] } });
  MAKE[kind](D, phone);
  return D.parts;
}
