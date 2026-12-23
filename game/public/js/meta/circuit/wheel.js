// A Send car's wheel (model.js): a tire with grooves and a rounded shoulder, a stepped rim barrel you see into, forged spokes
// swept out from the hub in the car's own pattern, a drilled disc, a hub cap and its nuts; and the calliper that grips the disc
// (part of the body: it doesn't turn).
import * as THREE from "three";
import { lerp } from "../../helpers.js";

/** A profile [[radius, along the axle], …] turned round the x axis; it faces out where the profile runs toward +x. */
export function turn(prof, seg = 36, a0 = 0, a1 = Math.PI * 2) {
  const pos = [], idx = [], n = prof.length;
  for (let i = 0; i <= seg; i++) { const a = lerp(a0, a1, i / seg), c = Math.cos(a), s = Math.sin(a); for (const [r, x] of prof) pos.push(x, r * c, r * s); }
  for (let i = 0; i < seg; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setIndex(idx), g.computeVertexNormals();
  if (a1 - a0 > 6.28) { const N = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3(); for (let j = 0; j < n; j++) { v.fromBufferAttribute(N, j).add(w.fromBufferAttribute(N, seg * n + j)).normalize(); N.setXYZ(j, v.x, v.y, v.z), N.setXYZ(seg * n + j, v.x, v.y, v.z); } }
  return g;
}
/** A turned part whose edges stay crisp: each stretch of the profile on its own. */
const crisp = (parts, seg) => parts.map((p) => turn(p, seg));

/** One spoke, hub to rim: st(k 0…1) → { r, a (round), x (along the axle), w (half width), d (depth) }; its edges bevelled. */
function spoke(st, n = 7) {
  const pos = [], idx = [], F = Array.from({ length: n + 1 }, (_, i) => st(i / n));
  const at = (q, side, dx) => { const c = Math.cos(q.a), s = Math.sin(q.a); return [q.x + dx, q.r * c - side * s, q.r * s + side * c]; };
  const lines = (q) => { const b = Math.min(q.w * 0.42, 0.007); return [[-q.w, -q.d], [-q.w, -b], [-q.w + b, 0], [q.w - b, 0], [q.w, -b], [q.w, -q.d]].map(([s, x]) => at(q, s, x)); };
  for (let e = 0; e < 5; e++) {
    const o = pos.length / 3;
    for (const q of F) { const l = lines(q); pos.push(...l[e], ...l[e + 1]); }
    for (let i = 0; i < n; i++) { const a = o + i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setIndex(idx), g.computeVertexNormals();
  return g;
}

/** Its parts as [geometry, material] for the car's left side (its face toward +x), the material by name: see wheel(). */
function parts(r, width, rim) {
  const hw = width / 2, side = r * 0.755, out = [], put = (g, m) => { for (const q of Array.isArray(g) ? g : [g]) out.push([q, m]); };
  // the tire: beads, bulged walls, a round shoulder, three grooves round a flat tread
  const T = [[side - 0.004, -hw * 0.86], [side + 0.012, -hw * 0.97], [lerp(side, r, 0.45), -hw * 1.03], [r - 0.03, -hw * 0.985], [r - 0.01, -hw * 0.89], [r - 0.002, -hw * 0.76]];
  const wall = T.map(([a, b]) => [a, -b]).reverse(), tread = [[r - 0.002, -hw * 0.76]];
  for (const g of [-0.42, 0, 0.42]) tread.push([r, hw * g - 0.009], [r - 0.009, hw * g - 0.006], [r - 0.009, hw * g + 0.006], [r, hw * g + 0.009]);
  tread.push([r - 0.002, hw * 0.76]);
  put([turn(T, 40), turn(tread, 40), turn(wall, 40)], "tire");
  put(turn([[lerp(side, r, 0.62), hw * 1.022], [lerp(side, r, 0.56), hw * 1.034], [lerp(side, r, 0.5), hw * 1.036]].map(([a, b]) => [a, b + 0.0008]), 40), "band");
  // the rim: a polished lip, a step, the barrel running back into the dark
  put(crisp([[[side - 0.018, hw * 0.93], [side + 0.006, hw * 0.96], [side + 0.009, hw * 0.9]].reverse(), [[side - 0.018, hw * 0.93], [side - 0.021, hw * 0.72]]], 40), rim === "dish" ? "silver" : "rim");
  put(crisp([[[side - 0.021, hw * 0.72], [side - 0.034, hw * 0.66]], [[side - 0.034, hw * 0.66], [side - 0.04, -hw * 0.2], [side - 0.03, -hw * 0.95]]], 40), "barrel");
  const lip = side - 0.022, face = hw * (rim === "dish" ? 0.42 : 0.78), deep = rim === "dish" ? 0 : rim === "aero" ? 0.012 : 0.045;
  const R = (k) => lerp(0.036, lip, k), X = (k) => face - deep * (1 - k) ** 1.7;
  const ring = (n, fn, mat = "rim") => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; for (const f of [fn].flat()) put(spoke((k) => ({ r: R(k), x: X(k), ...f(k, a) })), mat); } };
  const blade = (w0, w1, sweep = 0, d = 0.028, off = 0) => (k, a) => ({ a: a + off * k + sweep * k * k, w: lerp(w0, w1, k) + 0.006 * Math.max(0, k - 0.86) / 0.14, d });
  if (rim === "aero") {
    put(turn([[lip, face - 0.004], [lip * 0.8, face + 0.006], [lip * 0.4, face + 0.004], [0.03, face - 0.004]], 40), "cover");
    ring(5, (k, a) => ({ r: lerp(lip * 0.42, lip * 0.93, k), x: face + 0.009, a: a + 0.5 * k * k, w: 0.004 + 0.026 * Math.sin(Math.PI * Math.min(1, 0.1 + k * 0.85)), d: 0.004 }), "dark");
    ring(5, (k, a) => ({ r: lerp(lip * 0.3, lip * 0.95, k), x: face + 0.011, a: a + 0.63 + 0.5 * k * k, w: 0.006, d: 0.006 }), "silver");
  } else if (rim === "dish") ring(6, blade(0.026, 0.034, 0, 0.036));
  else if (rim === "spoke5") ring(5, [blade(0.017, 0.0125, 0, 0.034, 0.2), blade(0.017, 0.0125, 0, 0.034, -0.2)]);
  else if (rim === "turbine") ring(13, blade(0.009, 0.016, 0.5, 0.026));
  else if (rim === "mesh") ring(10, [blade(0.009, 0.007, 0, 0.022, 0.42), blade(0.009, 0.007, 0, 0.02, -0.42)]);
  else ring(10, blade(0.0125, 0.0105, 0, 0.03));
  // the hub: a boss, a cap, five nuts (one big one on a centre-lock)
  const x0 = X(0);
  put(crisp([[[0.05, x0 - 0.03], [0.05, x0 + 0.002]], [[0.05, x0 + 0.002], [0.026, x0 + 0.006]]], 24), "rim");
  put(turn([[0.027, x0 + 0.002], [0.026, x0 + 0.012], [0.018, x0 + 0.016], [0.0004, x0 + 0.018]], 24), rim === "centrelock" ? "accent" : "dark");
  if (rim === "centrelock") put(new THREE.CylinderGeometry(0.036, 0.04, 0.04, 6).rotateZ(-Math.PI / 2).translate(x0 + 0.02, 0, 0), "accent");
  else for (let i = 0; i < 5; i++) { const a = ((i + 0.5) / 5) * Math.PI * 2; put(new THREE.CylinderGeometry(0.0058, 0.0065, 0.014, 6).rotateZ(-Math.PI / 2).translate(x0 + 0.006, 0.0385 * Math.cos(a), 0.0385 * Math.sin(a)), "silver"); }
  // the disc: its hat, its face, the holes drilled through it
  const dr = side * 0.82, xd = -hw * 0.06;
  put(crisp([[[dr, xd - 0.026], [dr, xd]], [[dr, xd], [dr * 0.56, xd]], [[dr * 0.56, xd], [dr * 0.53, xd + 0.02], [0.03, xd + 0.022]]], 40), "disc");
  for (let i = 0; i < 16; i++) for (const [j, k] of [[0, 0.66], [1, 0.78], [2, 0.9]]) { const a = ((i + j * 0.33) / 16) * Math.PI * 2; put(new THREE.CircleGeometry(0.0052, 6).rotateY(Math.PI / 2).translate(xd + 0.0012, dr * k * Math.cos(a), dr * k * Math.sin(a)), "hole"); }
  return out;
}

const made = new Map();
/** mats: { tire, band, rim, silver, dark, barrel, cover, accent, disc, hole }; sx: the side of the car its face is toward. */
export function buildWheel(r, width, sx, rim, mats) {
  const k = `${r}|${width}|${rim}`, g = new THREE.Group();
  if (!made.has(k)) made.set(k, parts(r, width, rim));
  for (const [geo, mat] of made.get(k)) { const q = new THREE.Mesh(geo, mats[mat]); if (sx < 0) q.rotation.y = Math.PI; g.add(q); }
  return g;
}

/** The calliper over the disc's back edge: a bridged block that follows its curve (its middle on the wheel's). */
export function buildCalliper(r, width, sx, mat) {
  const side = r * 0.755, a = side * 0.6, b = side * 0.9, x0 = -width * 0.16, x1 = width * 0.2, bev = 0.012, mid = -sx * (Math.PI / 2 - 0.35), w = 0.52; // (toward the back, a little up)
  const sec = [[a, x1 - bev], [a + bev, x1], [b - bev, x1], [b, x1 - bev], [b, x0 + bev], [b - bev, x0], [a + bev, x0], [a, x0 + bev], [a, x1 - bev]].reverse();
  const g = new THREE.Group(), q = new THREE.Mesh(turn(sec, 10, mid - w, mid + w), mat);
  g.add(q);
  for (const e of [-1, 1]) {
    const t = mid + e * w, c = Math.cos(t), s = Math.sin(t), pos = [], idx = [];
    for (const [rr, x] of sec.slice(0, -1)) pos.push(x, rr * c, rr * s);
    for (let i = 1; i < 7; i++) e < 0 ? idx.push(0, i, i + 1) : idx.push(0, i + 1, i);
    const cap = new THREE.BufferGeometry();
    cap.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), cap.setIndex(idx), cap.computeVertexNormals();
    g.add(new THREE.Mesh(cap, mat));
  }
  if (sx < 0) g.rotation.y = Math.PI;
  return g;
}
