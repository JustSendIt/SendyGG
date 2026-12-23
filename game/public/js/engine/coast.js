// What stands by the sea in every core game (UNIVERSE.md §4 "The look"): boats lofted hull by hull and the swell they ride,
// palms in groves, a lighthouse.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { palmGeos } from "../meta/palm.js";
import { acc, col, instanced, paintGeo, std } from "../racing/build.js";
import { darkSteel } from "../racing/trackside.js";
import { lerp, smooth } from "../helpers.js";

export const lathe = (pts, n = 32) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
export const join = (...l) => mergeGeometries(l.map((g) => (g.index ? g.toNonIndexed() : g)));

/** A boat's hull, lofted from bow to stern: round at the turn of the bilge, sheer rising to the bow. */
export function hull(len, beam, deep, { color = "#f6f8f8", band = "#1f8f3f", deck = "#b98d58" } = {}) {
  const A = acc(), n = 14, m = 9, at = (i, j) => {
    const u = i / n, w = beam * 0.5 * (Math.sin(Math.min(1, u * 1.35) * Math.PI * 0.5) ** 0.8) * (1 - 0.16 * smooth(0.7, 1, u)), a = (j / m) * Math.PI * 0.5, sheer = 0.32 * deep * (1 - u) ** 2;
    return [Math.sin(a) ** 0.7 * w, -deep * Math.cos(a) ** 0.8 * (0.35 + 0.65 * smooth(0, 0.3, u)) + (j / m) * sheer, len * (0.5 - u)];
  };
  for (const sd of [-1, 1])
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)].map(([x, y, z]) => [x * sd, y, z]);
        A.quad(...(sd > 0 ? v : [v[3], v[2], v[1], v[0]]), undefined, j === m - 2 ? band : j < 4 ? "#7b2f2a" : color);
      }
  for (let i = 0; i < n; i++) {
    const a = at(i, m), b = at(i + 1, m);
    A.quad([-a[0], a[1] - 0.05, a[2]], [a[0], a[1] - 0.05, a[2]], [b[0], b[1] - 0.05, b[2]], [-b[0], b[1] - 0.05, b[2]], undefined, deck);
  }
  const s = at(n, m), k = at(n, 0);
  A.quad([-s[0], s[1], s[2]], [s[0], s[1], s[2]], [s[0] * 0.7, k[1], s[2]], [-s[0] * 0.7, k[1], s[2]], undefined, color);
  return A.geometry();
}
/** A sailing boat: hull, coachroof, mast, a full main and jib. */
export function sailboat() {
  const g = [hull(8.4, 2.6, 0.9)], sail = (pts, bulge, c) => {
    const A = acc(), n = 8, [p, q, r] = pts, V = (u, v) => { const a = lerp(p[0], q[0], v), y = lerp(p[1], q[1], v), b = lerp(r[0], q[0], v), y2 = lerp(r[1], q[1], v); return [bulge * Math.sin(u * Math.PI) * (1 - v * 0.7), lerp(y, y2, u), lerp(a, b, u)]; };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) A.quad(V(i / n, j / n), V((i + 1) / n, j / n), V((i + 1) / n, (j + 1) / n), V(i / n, (j + 1) / n), undefined, c);
    return A.geometry();
  };
  g.push(paintGeo(new THREE.CylinderGeometry(0.05, 0.07, 10.4, 10).translate(0, 5.3, 0.6), "#d9dde0"), paintGeo(new THREE.CylinderGeometry(0.045, 0.045, 3.9, 8).rotateX(Math.PI / 2).translate(0.1, 1.5, -1.45), "#d9dde0"));
  g.push(sail([[0.5, 1.6], [0.5, 10.2], [-3.3, 1.6]], 0.42, "#fbfaf4"), sail([[0.72, 9.0], [0.72, 9.2], [4.0, 0.7]], 0.3, "#f3f1e6"), sail([[0.75, 1.0], [0.75, 9.2], [4.0, 0.7]], 0.36, "#c6f000"));
  g.push(paintGeo(new THREE.BoxGeometry(1.3, 0.5, 2.6, 2, 2, 2).translate(0, 0.32, 0.1), "#eef1f0"));
  return join(...g.map(strip));
}
/** A launch: hull, a glazed wheelhouse, seats. */
export function launch(c = "#f6f8f8", band = "#1f8f3f") {
  return join(...[hull(6.4, 2.2, 0.75, { color: c, band }), paintGeo(new THREE.BoxGeometry(1.35, 0.85, 1.5).translate(0, 0.55, 0.3), "#eef1ee"), paintGeo(new THREE.BoxGeometry(1.4, 0.42, 1.55).translate(0, 0.72, 0.3), "#1b2a36"), paintGeo(new THREE.BoxGeometry(1.6, 0.08, 1.9).translate(0, 1.02, 0.25), "#f7f7f2"), paintGeo(new THREE.BoxGeometry(1.4, 0.3, 0.5).translate(0, 0.16, -1.6), "#8c5a34")].map(strip));
}
/** A canal barge: long, low, glazed down its length. */
export function barge() {
  const g = [hull(12.5, 2.9, 0.8, { color: "#1d3a2b", band: "#c6f000", deck: "#8b6a43" }), paintGeo(new THREE.BoxGeometry(2.1, 0.95, 7.6).translate(0, 0.45, -0.6), "#7a2f28"), paintGeo(new THREE.BoxGeometry(2.3, 0.1, 7.9).translate(0, 0.96, -0.6), "#ece6d8")];
  for (let k = 0; k < 6; k++) g.push(paintGeo(new THREE.BoxGeometry(2.14, 0.42, 0.72).translate(0, 0.55, 2.2 - k * 1.15), "#d9ecf2"));
  for (let k = 0; k < 5; k++) g.push(paintGeo(new THREE.IcosahedronGeometry(0.28, 1).translate((k % 2 ? 1 : -1) * 0.7, 1.15, 2.4 - k * 1.4), ["#3f7f34", "#c9306e", "#e9a02f"][k % 3]));
  return join(...g.map(strip));
}
export const strip = (g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) q.deleteAttribute(k); return q; };
const vc = (o = {}) => std({ vertexColors: true, roughness: 0.8, ...o });
/** Palms (meta/palm.js, everywhere palms grow): at night their rings and coconuts are lit, by day they're husk and bark. */
export function grove(root, list, sc, { tier = 3, night = 0, rnd = Math.random } = {}) {
  if (!list.length) return { cull() {} };
  const by = new Map();
  for (const p of list) { const k = `${Math.floor(p.x / 100)},${Math.floor(p.z / 100)}`; (by.get(k) ?? by.set(k, []).get(k)).push({ x: p.x, y: p.y - 0.1, z: p.z, ry: rnd() * 6.28, rz: (rnd() - 0.5) * 0.12, s: sc[0] + rnd() * (sc[1] - sc[0]) }); }
  const N = palmGeos(tier >= 3 ? "light" : "far", "#ffffff"), F = palmGeos("far", "#ffffff"), sm = vc({ roughness: 0.55, side: THREE.DoubleSide }), nm = night > 0.3 ? new THREE.MeshBasicMaterial({ vertexColors: true }) : vc({ roughness: 0.7 }), cells = [];
  if (night <= 0.3) { const c = F.neon.attributes.color; for (let i = 0; i < c.count; i++) c.getX(i) > 0.5 ? c.setXYZ(i, 0.2, 0.12, 0.05) : c.setXYZ(i, 0.33, 0.25, 0.15); }
  for (const l of by.values()) {
    const a = instanced(N.satin, sm, l, { shadow: true }), b = instanced(F.satin, sm, l, { shadow: true }), c = instanced(F.neon, nm, l);
    root.add(a, b, c), cells.push([a, b, c]);
  }
  return { cull(eye) { for (const [a, b, c] of cells) { const d = a.boundingSphere.center.distanceTo(eye) - a.boundingSphere.radius; (a.visible = d < 40), (b.visible = !a.visible && d < 900), (c.visible = d < 420); } } };
}
/** Boats at list's places ({ x, y, z, ry, s }), riding the swell: { mesh, update(t) }. */
export function afloat(root, geo, list) {
  const m = instanced(geo, vc({ roughness: 0.45, side: THREE.DoubleSide }), list, { shadow: true }), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  root.add(m);
  return { mesh: m, update(t) { list.forEach((o, i) => m.setMatrixAt(i, M.compose(p.set(o.x, o.y + 0.14 * Math.sin(t * 0.9 + o.x), o.z), q.setFromEuler(e.set(0.03 * Math.sin(t * 0.8 + o.z), o.ry, 0.05 * Math.sin(t * 0.7 + o.x * 0.7), "YXZ")), s.setScalar(o.s)))), (m.instanceMatrix.needsUpdate = true); } };
}
/** A lighthouse in green and white, 28 m to its cap, standing at p. */
export function lighthouse(root, p) {
  const g = new THREE.Group(), S = (geo, mat, sh = true) => { const m = new THREE.Mesh(geo, mat); (m.castShadow = sh), (m.receiveShadow = true), g.add(m); return m; };
  g.position.set(p.x, p.y - 0.6, p.z);
  const tower = lathe([[4.4, 0], [4.4, 0.9], [3.5, 1.0], ...Array.from({ length: 24 }, (_, k) => [3.3 - k * 0.055, 1.1 + k * 0.92]), [2.6, 22.6], [2.9, 22.9], [2.9, 23.2], [0, 23.2]], 48);
  S(paintGeo(tower, (x, y) => (y < 1 || y > 22.4 ? "#e9e6dc" : Math.floor((y - 1) / 5.35) % 2 ? "#1f8f3f" : "#f7f6f0")), vc({ roughness: 0.55 }));
  S(lathe([[1.75, 23.2], [1.75, 23.8]], 24), std({ color: "#f0eee6", side: THREE.DoubleSide }));
  S(lathe([[1.7, 23.8], [1.7, 26.2]], 24), std({ color: "#bfe0ea", roughness: 0.05, transparent: true, opacity: 0.35, side: THREE.DoubleSide }), false);
  S(join(...[lathe([[2.15, 26.1], [2.05, 26.35], [1.2, 27.3], [0.3, 27.8], [0.24, 28.3], [0, 28.45]], 28), ...Array.from({ length: 12 }, (_, k) => new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6).translate(1.7, 25, 0).rotateY((k / 12) * 6.283)), ...Array.from({ length: 24 }, (_, k) => new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6).translate(2.8, 23.75, 0).rotateY((k / 24) * 6.283)), new THREE.TorusGeometry(2.8, 0.04, 8, 48).rotateX(Math.PI / 2).translate(0, 24.3, 0)].map(strip)), darkSteel());
  S(new THREE.SphereGeometry(0.6, 20, 14).translate(0, 25, 0), new THREE.MeshBasicMaterial({ color: col("#fff1c4").multiplyScalar(3.2) }), false);
  for (let k = 0; k < 6; k++) S(new THREE.BoxGeometry(0.75, 1.3, 0.4).translate(0, 4 + k * 3, 3.25 - (3 + k * 3) * 0.06).rotateY(k * 1.9), std({ color: "#1b2a36", roughness: 0.1 }), false);
  root.add(g);
  return g;
}
