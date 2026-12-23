// The finish carpentry on Send Royale's places and the Arenas: what every wall, stair, crate, car and container of a
// layout (arenas/kit.js marks) wears, whichever map it's on. Only to look at: nothing here stands where you could walk.
//   doors and windows   a frame, a header, a sill; a threshold underfoot
//   rooms               a course under the eaves, downpipes at the corners, a lamp on the ceiling
//   stairs              a nosing on each step, a string up either side
//   sandbags            every bag of the wall
//   crates              battens round the edges, a brace across each face
//   cars and trucks     coachwork, glass, lamps and wheels over the boxes they stop you with
//   containers          corrugated sides, corner posts, doors with their bars
//
//   const T = trimOf({ boxes, posts, marks }, { phone, hidden })   → { parts: [[finish, geometry]…], bags: Matrix4[], skip(box, i) }
import * as THREE from "three";
import { paintGeo } from "../../racing/build.js";
import { MATS } from "./arenas/kit.js";
import { TEX } from "./arena-tex.js";
import { faced, softBox, turned } from "./solids.js";

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), ONE));
/** What a wall's frames are made of: [finish, color]. */
const FRAME = { brick: ["wood", "#e9e4d8"], plaster: ["wood", "#5b432f"], sandstone: ["wood", "#5b432f"], ochre: ["wood", "#3f6a70"], white: ["painted", "#39424a"], wood: ["wood", "#c9a877"], darkwood: ["wood", "#a9834f"], planks: ["wood", "#5a412c"], marble: ["gold", "#e2b65a"], gold: ["painted", "#2b2f33"], red: ["painted", "#f1eee6"], green: ["painted", "#16301c"], yellow: ["painted", "#2b2f33"], blue: ["painted", "#f1eee6"] };
const METALLIC = new Set(["steel", "rust", "red", "blue", "green", "yellow", "black", "orange", "paint"]), STONY = new Set(["sandstone", "stone", "dirt", "marble", "sand", "cobble", "snow", "ice", "brick", "moss"]);

/* ---------- a car, along x, its nose at +x ---------- */
let CAR = null;
const poly = (pts) => { const s = new THREE.Shape(); pts.forEach((p, i) => (i ? (p.length > 2 ? s.quadraticCurveTo(p[2], p[3], p[0], p[1]) : s.lineTo(p[0], p[1])) : s.moveTo(p[0], p[1]))); return s; };
export const slab = (shape, depth, bevel = 0.05, seg = 3, curve = 8) => new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: seg, curveSegments: curve, steps: 1 }).translate(0, 0, -(depth - bevel * 2) / 2);
/** A wheel, its axle along z. */
export function wheel(r = 0.34, w = 0.24, rim = "#c9ced6", seg = 28) {
  const parts = [["rubber", paintGeo(turned([[r * 0.62, -w / 2], [r * 0.9, -w / 2], [r * 0.985, -w * 0.36], [r, -w * 0.2], [r, w * 0.2], [r * 0.985, w * 0.36], [r * 0.9, w / 2], [r * 0.62, w / 2]], seg).rotateX(Math.PI / 2), "#17181a")]];
  for (const s of [-1, 1]) {
    parts.push(["metal", paintGeo(turned([[r * 0.66, 0], [r * 0.63, 0.03], [r * 0.56, 0.035], [r * 0.52, -0.02], [r * 0.52, -0.05], [0, -0.05]], seg).rotateX(s * Math.PI / 2).translate(0, 0, s * (w / 2 - 0.02)), rim)]);
    for (let k = 0; k < 5; k++) parts.push(["metal", paintGeo(faced(softBox(r * 0.13, r * 0.56, 0.045, 0.015, 2).translate(0, r * 0.3, 0).rotateZ((k / 5) * Math.PI * 2).translate(0, 0, s * (w / 2 - 0.035)), { y0: -r }), rim)]);
    parts.push(["metal", paintGeo(turned([[r * 0.17, -0.05], [r * 0.17, 0.02], [r * 0.1, 0.04], [0, 0.04]], 14).rotateX(s * Math.PI / 2).translate(0, 0, s * (w / 2 - 0.03)), "#8d949c")]);
  }
  return parts;
}
function car() {
  if (CAR) return CAR;
  const parts = [], add = (fin, color, g, y0 = 0) => parts.push([fin, g.attributes.aFace ? paintGeo(g, color) : paintGeo(faced(g, { y0 }), color)]);
  // the body's side, its arches cut out of it
  const s = new THREE.Shape();
  s.moveTo(-2.16, 0.36), s.quadraticCurveTo(-2.24, 0.62, -2.18, 0.84), s.quadraticCurveTo(-2.1, 0.94, -1.7, 0.95), s.lineTo(0.95, 0.96), s.quadraticCurveTo(1.7, 0.9, 2.05, 0.74), s.quadraticCurveTo(2.24, 0.62, 2.18, 0.36), s.lineTo(1.83, 0.3);
  s.absarc(1.42, 0.34, 0.41, 0, Math.PI, false), s.lineTo(1.0, 0.24), s.lineTo(-1.0, 0.24), s.absarc(-1.42, 0.34, 0.41, 0, Math.PI, false), s.lineTo(-1.83, 0.3);
  add("body", "#ffffff", slab(s, 1.78, 0.1, 4, 12));
  // the glasshouse, leaning in as it rises; the roof, its pillars
  const lean = (g) => { const P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, P.getZ(i) * (1 - 0.3 * Math.max(0, P.getY(i) - 0.94))); g.computeVertexNormals(); return g; };
  add("pane", "#1b242b", lean(slab(poly([[-1.72, 0.94], [-1.28, 1.42], [0.18, 1.43], [0.98, 0.95]]), 1.54, 0.06, 2)));
  add("body", "#ffffff", softBox(1.5, 0.07, 1.3, 0.034, 3).translate(-0.55, 1.455, 0));
  for (const z of [-1, 1]) for (const [a, b] of [[[-1.7, 0.95], [-1.27, 1.45]], [[-0.52, 0.95], [-0.5, 1.45]], [[0.98, 0.95], [0.17, 1.45]]]) {
    const c = new THREE.LineCurve3(new THREE.Vector3(a[0], a[1], z * 0.765), new THREE.Vector3(b[0], b[1], z * 0.65));
    add("body", "#ffffff", new THREE.TubeGeometry(c, 1, 0.035, 6));
  }
  for (const x of [-1, 1]) add("matte", "#22252a", softBox(0.16, 0.2, 1.72, 0.06, 3).translate(x * 2.13, 0.4, 0)); // bumpers
  add("matte", "#101214", softBox(0.05, 0.13, 0.92, 0.02, 2).translate(2.16, 0.62, 0)); // the grille
  for (const z of [-1, 1]) {
    add("glow", "#fff6df", softBox(0.1, 0.1, 0.34, 0.04, 3).translate(2.08, 0.69, z * 0.64)), add("glow", "#a3141a", softBox(0.06, 0.14, 0.4, 0.025, 2).translate(-2.16, 0.74, z * 0.62));
    add("matte", "#1a1c1f", softBox(2.1, 0.07, 0.03, 0.012, 2).translate(-0.05, 0.3, z * 0.885)); // sill trim
    add("body", "#ffffff", softBox(0.12, 0.1, 0.2, 0.04, 3).translate(0.78, 1.0, z * 0.92)); // mirrors
    for (const x of [-0.5, 0.62, -1.24]) add("matte", "#17191c", new THREE.BoxGeometry(0.012, 0.5, 0.006).translate(x, 0.68, z * 0.889)); // shut lines
    for (const x of [-0.75, 0.36]) add("metal", "#d5dade", softBox(0.16, 0.025, 0.03, 0.01, 2).translate(x, 0.84, z * 0.9));
  }
  for (const x of [-1.42, 1.42]) for (const z of [-0.76, 0.76]) for (const [f, g] of wheel(0.34, 0.24)) parts.push([f, g.translate(x, 0.34, z)]);
  return (CAR = parts);
}
let TRUCK = null;
function truck() {
  if (TRUCK) return TRUCK;
  const parts = [], add = (fin, color, g) => parts.push([fin, g.attributes.aFace ? paintGeo(g, color) : paintGeo(faced(g), color)]);
  add("painted", "#e9ebe8", softBox(5.75, 2.45, 2.44, 0.06, 2).translate(-1.1, 2.17, 0)); // the box
  for (let k = 0; k < 9; k++) for (const z of [-1, 1]) add("metal", "#b9bec4", softBox(0.05, 2.3, 0.03, 0.012, 1).translate(-3.75 + k * 0.66, 2.17, z * 1.23));
  add("matte", "#22252a", new THREE.BoxGeometry(7.6, 0.24, 0.9).translate(-0.1, 0.78, 0)); // its frame
  add("body", "#ffffff", slab(poly([[1.98, 0.62], [1.98, 2.86], [2.3, 3.02], [3.3, 2.98], [3.62, 1.95, 3.55, 2.6], [3.9, 1.6], [3.92, 0.62]]), 2.36, 0.12, 4));
  add("pane", "#1b242b", slab(poly([[3.36, 1.92], [3.36, 2.78], [3.42, 2.78], [3.76, 1.92]]), 2.02, 0.04, 2));
  for (const z of [-1, 1]) add("pane", "#1b242b", slab(poly([[2.5, 1.8], [2.5, 2.7], [3.2, 2.7], [3.42, 1.8]]), 0.06, 0.02, 1).translate(0, 0, z * 1.17)), add("glow", "#fff6df", softBox(0.08, 0.18, 0.34, 0.04, 2).translate(3.93, 1.0, z * 0.86)), add("matte", "#17191c", softBox(0.1, 0.4, 0.14, 0.03, 2).translate(3.5, 2.2, z * 1.3));
  add("matte", "#17191c", softBox(0.12, 0.34, 2.3, 0.05, 2).translate(3.94, 0.66, 0));
  for (const x of [-2.6, 2.7]) for (const z of [-1.02, 1.02]) for (const [f, g] of wheel(0.5, 0.36, "#8f959c")) parts.push([f, g.translate(x, 0.5, z)]);
  return (TRUCK = parts);
}
/** A shipping container's coat, along x: ribbed sides, posts and rails, its doors at +x. */
function container(len, color) {
  const parts = [], add = (fin, c, g) => parts.push([fin, paintGeo(g.attributes.aFace ? g : faced(g), c)]), h = 2.6, w = 2.44, L = len / 2;
  const ribs = (across, n0) => { // a sheet of ribs, standing up along x
    const n = Math.max(6, Math.round((len - 0.3) / 0.28)), s = (len - 0.3) / n, P = [], N = [], I = [], prof = [[0, 0], [0.1, 0], [0.14, -0.045], [0.24, -0.045], [0.28, 0]].map(([a, b]) => [(a / 0.28) * s, b]);
    for (let k = 0; k < n; k++) for (let j = 0; j < 4; j++) {
      const [a, da] = prof[j], [b, db] = prof[j + 1], x0 = -L + 0.15 + k * s, l = Math.hypot(b - a, db - da), nx = -(db - da) / l, nz = (b - a) / l, v = P.length / 3;
      for (const [x, d, y] of [[x0 + a, da, 0], [x0 + b, db, 0], [x0 + b, db, across], [x0 + a, da, across]]) P.push(x, y, d), N.push(nx, 0, nz);
      I.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2)), g.setIndex(I);
    return g;
  };
  add("painted", color, ribs(h - 0.3).translate(0, 0.16, w / 2 - 0.02)), add("painted", color, ribs(h - 0.3).rotateY(Math.PI).translate(0, 0.16, -w / 2 + 0.02)), add("painted", color, ribs(w - 0.2).rotateX(-Math.PI / 2).translate(0, h - 0.03, w / 2 - 0.1));
  for (const z of [-1, 1]) for (const y of [0.08, h - 0.07]) add("painted", color, softBox(len, 0.15, 0.1, 0.02, 1).translate(0, y, z * (w / 2 - 0.05)));
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) { add("painted", color, softBox(0.15, h, 0.15, 0.02, 1).translate(x * (L - 0.075), h / 2, z * (w / 2 - 0.075))); for (const y of [0.06, h - 0.06]) add("metal", "#6d7276", softBox(0.19, 0.13, 0.19, 0.02, 1).translate(x * (L - 0.09), y, z * (w / 2 - 0.09))); }
    for (const y of [0.08, h - 0.07]) add("painted", color, softBox(0.1, 0.15, w, 0.02, 1).translate(x * (L - 0.05), y, 0));
    add("painted", color, softBox(0.05, h - 0.2, w - 0.24, 0.015, 1).translate(x * (L - 0.07), h / 2, 0));
  }
  for (const z of [-0.78, -0.3, 0.3, 0.78]) add("metal", "#a9aeb2", new THREE.CylinderGeometry(0.022, 0.022, h - 0.24, 8).translate(L - 0.02, h / 2, z)), add("metal", "#a9aeb2", softBox(0.04, 0.05, 0.3, 0.015, 1).translate(L - 0.01, 1.05, z + (z < 0 ? 0.13 : -0.13)));
  add("rubber", "#141516", new THREE.BoxGeometry(0.02, h - 0.24, 0.03).translate(L - 0.035, h / 2, 0));
  return parts;
}
/** One sandbag: a filled sack, flattened, its ends tucked. */
export function bag() {
  const g = new THREE.SphereGeometry(1, 10, 6), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const p = [P.getX(i), P.getY(i), P.getZ(i)].map((v, k) => Math.sign(v) * Math.abs(v) ** [0.62, 0.8, 0.7][k]), k = 1 - 0.18 * Math.abs(p[0]) ** 6;
    P.setXYZ(i, p[0] * 0.3, p[1] * 0.108 * k * (1 - 0.1 * Math.sin(p[0] * 5) * p[2]), p[2] * 0.19 * k);
  }
  g.computeVertexNormals();
  return paintGeo(faced(g, { y0: -0.13 }), "#b3a27c");
}

export function trimOf({ boxes, marks }, { phone = false, hidden = () => false } = {}) {
  const parts = [], bags = [], gone = new Set(), add = (fin, color, g, y0 = 0, y1 = null) => parts.push([fin, paintGeo(g.attributes.aFace ? g : faced(g, { y0, y1 }), color)]);
  const solid = (x, y, z) => boxes.some((b) => x > b[0] && x < b[2] && z > b[1] && z < b[3] && y > b[4] && y < b[5]);
  for (const o of marks.openings ?? []) {
    const [fin, color] = FRAME[o.mat] ?? ["painted", "#2f353a"], y0 = o.y + o.sill, y1 = o.y + o.top, h = y1 - y0, d = o.t + 0.07, b = o.sill > 0 ? 0.075 : 0.1, ry = o.alongX ? 0 : Math.PI / 2;
    if (o.w < 0.5 || h < 0.3 || o.t > 1) continue;
    const at = (g, along, y, out = 0) => place(g, o.x + (o.alongX ? along : out), y, o.z + (o.alongX ? out : along), 0, ry, 0);
    for (const s of [-1, 1]) add(fin, color, at(softBox(b, h, d, 0.018, 2), s * (o.w / 2 - b / 2), (y0 + y1) / 2), y0 - 0.4);
    add(fin, color, at(softBox(o.w + 0.02, b, d, 0.018, 2), 0, y1 - b / 2), y0 - 1);
    if (o.sill > 0) add(STONY.has(o.mat) || o.mat === "plaster" || o.mat === "concrete" ? "matte" : fin, STONY.has(o.mat) || o.mat === "plaster" || o.mat === "concrete" ? "#bcb6aa" : color, at(softBox(o.w + 0.2, 0.07, d + 0.14, 0.02, 2), 0, y0 + 0.012), y0 - 1);
    else if (o.y > 0.02 || !STONY.has(o.mat)) add("metal", "#7e8488", at(new THREE.BoxGeometry(o.w - 0.04, 0.016, d), 0, o.y + 0.012), o.y - 0.3);
  }
  for (const r of marks.rooms ?? []) {
    const [fin, color] = FRAME[r.mat] ?? ["painted", "#2f353a"], y = r.y + r.h, e = r.t / 2 + 0.05, w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    if (r.roof) for (const s of [-1, 1]) add(fin, color, place(softBox(w + e * 2, 0.13, 0.07, 0.02, 1), cx, y - 0.075, cz + s * (d / 2 + e - 0.02)), r.y), add(fin, color, place(softBox(0.07, 0.13, d + e * 2, 0.02, 1), cx + s * (w / 2 + e - 0.02), y - 0.075, cz), r.y);
    if (!phone && r.roof && r.h > 2.6 && !METALLIC.has(r.mat)) for (const [sx, sz] of [[1, 1], [-1, -1]]) add("painted", "#4a5157", place(new THREE.CylinderGeometry(0.045, 0.045, r.h - 0.15, 8), cx + sx * (w / 2 + r.t / 2 + 0.05), r.y + r.h / 2 - 0.05, cz + sz * (d / 2 - 0.25)), r.y);
    if (r.roof && w > 2.4 && d > 2.4) {
      const along = w > d; // a lamp down the middle of the ceiling
      add("painted", "#d9dcda", place(softBox(1.3, 0.05, 0.2, 0.02, 1), cx, y - 0.03, cz, 0, along ? 0 : Math.PI / 2, 0), r.y), add("glow", "#fff3d6", place(new THREE.BoxGeometry(1.16, 0.03, 0.09), cx, y - 0.065, cz, 0, along ? 0 : Math.PI / 2, 0), r.y);
    }
  }
  for (const f of marks.flights ?? []) {
    const wood = /wood|planks/.test(f.mat), stone = STONY.has(f.mat), T = 0.45, R = (f.to - f.from) / f.n, ax = f.sx !== 0;
    if (!stone) for (let i = 0; i < f.n; i++) { // the nosings
      const along = i * T + 0.03, y = f.from + Math.min(f.to - f.from, (i + 1) * 0.3), g = new THREE.BoxGeometry(ax ? 0.05 : f.w - 0.06, 0.014, ax ? f.w - 0.06 : 0.05);
      add(wood ? "wood" : "painted", wood ? "#c9a877" : i === 0 || i === f.n - 1 ? "#e3b62f" : "#c9c7bd", g.translate(f.x + f.sx * along, y + 0.004, f.z + f.sz * along), f.from - 0.5);
    }
    const len = Math.hypot(f.n * T, f.to - f.from), pitch = Math.atan2(R, T), mid = (f.n * T) / 2;
    if (!stone && f.n > 3) for (const s of [-1, 1]) { // a string either side, where that side is open
      const px = f.x + f.sx * mid + (ax ? 0 : s * (f.w / 2 + 0.12)), pz = f.z + f.sz * mid + (ax ? s * (f.w / 2 + 0.12) : 0);
      if (solid(px, (f.from + f.to) / 2 + 0.3, pz)) continue;
      const g = softBox(len, 0.34, 0.06, 0.015, 1).rotateZ(pitch).rotateY(ax ? (f.sx > 0 ? 0 : Math.PI) : f.sz > 0 ? -Math.PI / 2 : Math.PI / 2);
      add(wood ? "wood" : "painted", wood ? "#6d5136" : "#3b4248", g.translate(f.x + f.sx * mid + (ax ? 0 : s * (f.w / 2 + 0.02)), (f.from + f.to) / 2 + 0.13, f.z + f.sz * mid + (ax ? s * (f.w / 2 + 0.02) : 0)), f.from);
    }
  }
  boxes.forEach((b, i) => {
    if (hidden(b)) return;
    const mat = MATS[b[6]], w = b[2] - b[0], d = b[3] - b[1], h = b[5] - b[4];
    if (mat === "sandbag" && Math.min(w, d) > 0.5) {
      gone.add(i);
      const alongX = w >= d, L = alongX ? w : d, rows = Math.max(1, Math.round(h / 0.185)), n = Math.max(1, Math.round(L / 0.56)), s = L / n;
      for (let r = 0; r < rows; r++) for (let k = 0; k < n + (r % 2 ? 1 : 0); k++) for (const side of [-1, 1]) {
        const j = Math.sin(i * 12.9 + r * 78.2 + k * 37.7 + side * 3) * 43758.5, q = j - Math.floor(j), a = Math.min(L - 0.25, Math.max(0.25, (k + (r % 2 ? 0 : 0.5)) * s)), o = side * (Math.min(w, d) / 2 - 0.17) + (q - 0.5) * 0.05, y = b[4] + (r + 0.5) * (h / rows);
        bags.push(new THREE.Matrix4().compose(new THREE.Vector3(alongX ? b[0] + a : b[0] + w / 2 + o, y, alongX ? b[1] + d / 2 + o : b[1] + a), new THREE.Quaternion().setFromEuler(new THREE.Euler((q - 0.5) * 0.12, (alongX ? 0 : Math.PI / 2) + (q - 0.5) * 0.24, (q * 7 % 1 - 0.5) * 0.14)), new THREE.Vector3(s / 0.56 * (0.97 + q * 0.08), (h / rows / 0.185) * 1.04, 1)));
      }
    } else if (mat === "crate" && w > 0.6 && d > 0.6) {
      const t = 0.09, e = 0.025, cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2, cy = (b[4] + b[5]) / 2, C = "#8e6d42";
      for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) add("wood", C, softBox(t, h + e, t, 0.012, 1).translate(cx + sx * (w / 2 - t / 2 + e), cy, cz + sz * (d / 2 - t / 2 + e)), b[4], b[5]);
      for (const y of [b[4] + t / 2, b[5] - t / 2 + e]) for (const s of [-1, 1]) add("wood", C, softBox(w - t, t, t * 0.6, 0.012, 1).translate(cx, y, cz + s * (d / 2 - 0.02 + e)), b[4], b[5]), add("wood", C, softBox(t * 0.6, t, d - t, 0.012, 1).translate(cx + s * (w / 2 - 0.02 + e), y, cz), b[4], b[5]);
      for (const s of [-1, 1]) add("wood", C, softBox(Math.hypot(w, h) - 0.24, t, 0.03, 0.01, 1).rotateZ(Math.atan2(h, w)).translate(cx, cy, cz + s * (d / 2 + 0.012)), b[4], b[5]), add("wood", C, softBox(0.03, t, Math.hypot(d, h) - 0.24, 0.01, 1).rotateX(Math.atan2(h, d)).translate(cx + s * (w / 2 + 0.012), cy, cz), b[4], b[5]);
    }
  });
  // walls and towers of wood, boarded; of steel, in plates with their flanges
  boxes.forEach((b, i) => {
    const mat = MATS[b[6]], w = b[2] - b[0], d = b[3] - b[1], h = b[5] - b[4], wood = mat === "wood" || mat === "darkwood" || mat === "planks", plate = mat === "steel" || mat === "rust" || mat === "black" || mat === "red" || mat === "green" || mat === "yellow" || mat === "blue";
    if ((!wood && !plate) || h < 1.4 || gone.has(i) || phone || hidden(b)) return;
    const color = wood ? { wood: "#a77f58", darkwood: "#8a6546", planks: "#a07d55" }[mat] : new THREE.Color(TEX[mat]?.c ?? "#8d9399").multiplyScalar(mat === "black" ? 1.7 : 1.15);
    for (const [ax, s] of [[0, -1], [0, 1], [1, -1], [1, 1]]) { // ax 0: the faces across z, 1: across x
      const L = ax ? d : w, c = ax ? (s < 0 ? b[0] : b[2]) : s < 0 ? b[1] : b[3], lo = ax ? b[1] : b[0];
      if (L < 1.2) continue;
      const open = (t, y) => { const u = lo + t, o = c + s * 0.05; return !(ax ? solid(o, y, u) : solid(u, y, o)); }, put = (g, t, y, out) => add(wood ? "wood" : "painted", color, ax ? g.rotateY(Math.PI / 2).translate(c + s * out, y, lo + t) : g.translate(lo + t, y, c + s * out), b[4], b[5]);
      const step = wood ? 0.58 : 1.5, n = Math.max(1, Math.round(L / step)), y = (b[4] + b[5]) / 2;
      for (let k = 0; k <= n; k++) { const t = Math.min(L - 0.05, Math.max(0.05, (k / n) * L)); if (open(t, b[4] + 0.15) && open(t, y) && open(t, b[5] - 0.15)) put(softBox(k % n ? 0.06 : 0.12, h - 0.02, 0.05, 0.012, 1), t, y, 0.014); }
      const rows = Math.max(1, Math.round(h / 2.4));
      for (let q = 0; q <= rows; q++) { const Y = b[4] + 0.08 + (q / rows) * (h - 0.16); if (open(0.2, Y) && open(L / 2, Y) && open(L - 0.2, Y)) put(softBox(L - 0.02, wood ? 0.13 : 0.08, 0.07, 0.015, 1), L / 2, Y, 0.022); }
    }
  });
  const coat = (list, o, color) => { for (const [fin, g] of list) { const c = g.clone(); if (fin === "body") paintGeo(c, color); parts.push([fin === "body" ? "gloss" : fin, place(c, o.x, o.y ?? 0, o.z, 0, o.rot ? -Math.PI / 2 : 0, 0)]); } };
  for (const c of marks.cars ?? []) {
    const color = c.mat === "paint" ? "#8c9aa4" : c.mat === "white" ? "#eceee9" : TEX[c.mat]?.c ?? "#8c9aa4";
    if (c.k === "car") gone.add(c.at), gone.add(c.at + 1), coat(car(), c, color);
    else gone.add(c.at), coat(truck(), c, color);
  }
  for (const c of marks.containers ?? []) gone.add(c.at), coat(container(c.len, TEX[c.mat]?.c ?? "#9c3328"), c);
  return { parts, bags, skip: (b, i) => gone.has(i) };
}
