// What stands out in the Sendlands, built with the Citadel's own tools (builders.js): waystones, shrines, beacons, camps
// and their tents, trading posts, the carts, what every skill gathers at, the watchtowers and ruins, the Ascendant Gate,
// and the crossings. The bosses' lairs are lairs.js. landmarks.js draws them, each kind an instanced set.
//   const K = createWildKits({ mats, sun, low });
//   K.kit(build, off)   → [{ tint: "base" | "stone" | "cloth", name, geo }]   (off(x, z): how high the ground lies there, null for none)
//   K.BUILDS            { name: [whole, from afar] }        K.plain(name) → [[material, geo]] (every tint as drawn: art.js's own sets)
//   K.prop(kind) → [[material name, geo]]   (wild-props.js)
//   K.place(group, own materials, fn) builds something where it stands (K.fence, K.riftLip); the small lively things are wild-life.js
//   K.span(group, crossing, mended, yAt) → { dispose }   (yAt(t): the deck's height t of the way over)
import * as THREE from "three";
import { arch, column, entablature, mesher } from "../colosseum/mason.js";
import { bakedNature } from "../nature.js";
import { lifeBuilds } from "./wild-life.js";
import { wildProps } from "./wild-props.js";
import { DARK, DEEP, GOLD, GREEN, IRON, LIGHT, MARBLE, OAK, STONE, TAU, createBuilders, leaves, rnd } from "./builders.js";

const HIDE = "#c9b48c", ROPE = "#c4ad7c", CANVAS = "#efe5cc", SOOT = "#1d1512";

export function createWildKits({ mats, sun, low = false }) {
  const B = createBuilders({ root: new THREE.Group(), base: [0, 0, 0], at: () => 0, sun, low, mats, whole: true }), { cutL, round, face, tube, jewel, finial, spray, boothOf } = B;
  const plank = (M, ...a) => B.plank(typeof M === "function" ? M("wood") : M, ...a); // (a material's mesher, or a set of them: its wood)
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler();
  const pose = (x, y, z, yaw = 0, s = 1, rx = 0, rz = 0) => m4.compose(new THREE.Vector3(x, y, z), q4.setFromEuler(e4.set(rx, yaw, rz, "YXZ")), new THREE.Vector3(s, s, s)).clone();
  function kit(build, off = null) {
    const L = new Map(), into = (S) => { const f = (t) => (n) => { const k = `${t}|${n}`; return S.get(k) ?? S.set(k, mesher()).get(k); }; return { base: f("base"), stone: f("stone"), cloth: f("cloth") }; }, T = into(L);
    /** A piece of it on its own spot (and its own ground), turned, scaled, tipped. */
    T.piece = (x, z, yaw, fn, s = 1, { y = 0, rx = 0, rz = 0 } = {}) => {
      const o = off ? off(x, z) : 0, P = new Map();
      if (o == null) return;
      fn(into(P));
      for (const [k, M] of P) { const g = M.geo(); (L.get(k) ?? L.set(k, mesher()).get(k)).take(g, null, pose(x, o + y, z, yaw, s, rx, rz)), g.dispose(); }
    };
    build(T);
    return [...L].map(([k, M]) => { const [tint, name] = k.split("|"); return { tint, name, geo: M.geo() }; });
  }

  // --- rough things ---
  const bumpy = (g, seed, k) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + k * (0.5 * Math.sin(3.1 * x + 1.7 * z + seed) + 0.5 * Math.sin(4.3 * y - 2.1 * x + seed * 2.3) + 0.4 * Math.sin(5.7 * z + 3.3 * y + seed * 3.1)); p.setXYZ(i, x * n, y * n, z * n); } g.computeVertexNormals(); return g; };
  /** A boulder, faceted, w × h × d. */
  const rock = (M, x, y, z, w, h, d, color, seed = 1) => { const g = bumpy(new THREE.IcosahedronGeometry(1, low ? 1 : 2), seed, 0.17).scale(w, h, d); M.take(g, color, pose(x, y, z, seed * 1.7)), g.dispose(); };
  /** A stack of rock h tall, leaning rx, rz: broken faces, beds, a weathered foot (nature.js's outcrop, drawn out); a small one, a plain tooth. */
  const crag = (M, x, y, z, r, h, color, seed = 1, rx = 0, rz = 0) => {
    if (h <= 1.6) return tooth(M, x, y, z, r, h, color, seed, rx, rz);
    const c = new THREE.Color(color).multiplyScalar(1.55), dark = `#${c.clone().multiplyScalar(0.62).getHexString()}`, B = bakedNature("outcrop", { rock: `#${c.getHexString()}`, rock2: dark, strata: 0.55, lichen: 0.12, lichenCol: `#${c.clone().lerp(new THREE.Color("#ffffff"), 0.35).getHexString()}` }, (seed % 5) + 1), g = new THREE.BufferGeometry(), p = B.pos.slice(), top = B.pos.reduce((a, v, i) => (i % 3 === 1 ? Math.max(a, v) : a), 0.1), wide = B.pos.reduce((a, v, i) => (i % 3 !== 1 ? Math.max(a, Math.abs(v)) : a), 0.1);
    for (let i = 0; i < p.length; i += 3) { const t = Math.max(0, p[i + 1] / top), k = (1 - 0.5 * t ** 1.3) * (1 + 0.07 * Math.sin(t * 17 + seed)); p[i] = (p[i] / wide) * k + 0.22 * t * t * Math.sin(seed), p[i + 2] = (p[i + 2] / wide) * k + 0.18 * t * t * Math.cos(seed * 2), p[i + 1] /= top; }
    for (const [n, v] of [["position", p], ["normal", B.nrm], ["color", B.col]]) g.setAttribute(n, new THREE.Float32BufferAttribute(v, 3));
    M.take(g.scale(r * 1.25, h, r * 1.25), null, pose(x, y, z, seed * 1.9, 1, rx, rz)), g.dispose();
  };
  const tooth = (M, x, y, z, r, h, color, seed = 1, rx = 0, rz = 0) => {
    const g = new THREE.CylinderGeometry(r * 0.08, r, h, low ? 6 : 9, low ? 3 : 7).toNonIndexed(), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), t = p.getY(i) / h + 0.5, k = 1 + 0.2 * Math.sin(a * 2 + seed + t * 3) + 0.13 * Math.sin(a * 5 + seed * 2.1 - t * 7) + 0.1 * Math.sin(t * 19 + seed); p.setX(i, p.getX(i) * k + Math.sin(t * 2.6 + seed) * r * 0.16), p.setZ(i, p.getZ(i) * k + Math.cos(t * 2.1 + seed) * r * 0.16); }
    g.computeVertexNormals(), g.translate(0, h / 2, 0), M.take(g, color, pose(x, y, z, seed, 1, rx, rz)), g.dispose();
  };
  /** A six-sided crystal with its point. */
  const crystal = (M, x, y, z, r, h, color, yaw = 0, rx = 0, rz = 0) => {
    const g = new THREE.CylinderGeometry(r, r * 0.82, h * 0.74, 6, 1).toNonIndexed().translate(0, h * 0.37, 0), c = new THREE.ConeGeometry(r, h * 0.26, 6, 1).toNonIndexed().translate(0, h * 0.87, 0), m = pose(x, y, z, yaw, 1, rx, rz);
    for (const q of [g, c]) q.computeVertexNormals(), M.take(q, color, m), q.dispose();
  };
  const post = (M, x, y, z, h, r, color = OAK, seg = 10) => { const p = [[r * 0.86, h], [r, 0]]; (p.r = Math.max(r, 0.12)), M.lathe(x, y, z, [[0, h + r * 0.12], [r * 0.7, h + r * 0.1], ...p], { seg, color }); };
  /** Pieces of a fallen wall. */
  const rubble = (M, n, rx, rz, seed, color = LIGHT) => { const r = rnd(seed); for (let k = 0; k < n; k++) { const a = r() * TAU, q = 0.55 + 0.45 * r(), s = 0.28 + r() * 0.5, g = mesher(); g.block(0, -s * 0.3, 0, s * 1.5, s * 0.8, s, color, { r: 0.05, bottom: true }); const e = g.geo(); M.take(e, null, pose(Math.cos(a) * rx * q, 0.04 + s * 0.12, Math.sin(a) * rz * q, r() * 6, 1, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7)), e.dispose(); } };
  /** A wall broken off along its top, a course at a time: one face of stone, loose ones left on it. */
  const broken = (M, x, z, len, h, ry, seed, color = STONE, deep = 1.02) => {
    const n = Math.max(3, Math.round(len / 0.58)), w = len / n, c = Math.cos(ry), s = Math.sin(ry), r = rnd(seed), a = r() * 6, tops = [];
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, k = 0.68 + 0.24 * Math.sin(a + t * 4.2) + 0.12 * Math.sin(a * 2 + t * 11) + (r() - 0.5) * 0.12; tops.push(Math.max(1, Math.round((h * Math.min(1, k)) / 0.5)) * 0.5); }
    for (let i = 0; i < n; ) { let e = i + 1; while (e < n && tops[e] === tops[i]) e++; const u = -len / 2 + ((i + e) / 2) * w; M.block(x + u * c, -0.5, z - u * s, (e - i) * w, 0.5 + tops[i], deep, color, { ry, r: 0, u0: i * w, v0: -0.5 }); for (let q = i; q < e; q++) if (r() < 0.55) { const v = -len / 2 + (q + 0.3 + r() * 0.4) * w, k = 0.3 + r() * 0.3; M.block(x + v * c, tops[i] - 0.02, z - v * s, k * 1.3, k * (0.5 + r() * 0.4), Math.min(deep * 0.8, k * 1.4), color, { ry: ry + (r() - 0.5) * 0.5, r: 0.05, u0: r() * 3 }); } i = e; }
  };
  /** Ivy climbing it, both faces: stems that wander up, their leaves over one another. */
  const ivy = (M, x, z, len, h, ry, n, seed, off = 0.55) => { const r = rnd(seed), c = Math.cos(ry), s = Math.sin(ry); for (let k = 0, N = Math.max(1, Math.round(n / 8)); k < N; k++) { const e = r() < 0.6 ? 1 : -1, top = h * (0.45 + 0.6 * r()), g = leaves[Math.floor(r() * 3)]; let u = (r() - 0.5) * len; for (let y = 0.1; y < top; y += low ? 0.5 : 0.24) { u += (r() - 0.5) * 0.3, (u = Math.max(-len / 2, Math.min(len / 2, u))); const o = off + 0.03 + r() * 0.05; spray(M, x + u * c + e * o * s, y, z - u * s + e * o * c, [e * s + (r() - 0.5) * 0.7, 0.3, e * c + (r() - 0.5) * 0.7], 0.34 + 0.3 * r() * (1.2 - y / (top + 0.1)), g, 0.86 + 0.34 * r()); } } };
  const tufts = (M, n, rx, rz, seed) => { const r = rnd(seed); for (let k = 0; k < (low ? n / 3 : n); k++) { const a = r() * TAU, q = Math.sqrt(r()); spray(M, Math.cos(a) * rx * q, 0.14, Math.sin(a) * rz * q, [(r() - 0.5) * 1.4, 1, (r() - 0.5) * 1.4], 0.45 + r() * 0.4, leaves[k % 3], 0.8); } };
  /** A carved ring of gilt, round axis y. */
  const hoop = (M, x, y, z, r, t, color = GOLD, m = null) => { const g = new THREE.TorusGeometry(r, t, 7, low ? 20 : 40); m ? M.take(g, color, m) : M.take(g.rotateX(Math.PI / 2), color, pose(x, y, z)); g.dispose(); };
  const ringOf = (n, fn) => { for (let k = 0; k < n; k++) { const a = (k / n) * TAU; fn(Math.sin(a), Math.cos(a), a, k); } };
  /** A cloth hung from (x0, y, z) to (x1, y, z), h long, its foot cut to a V, bellied by the wind. */
  const banner = (M, x0, x1, y, z, h, color, trim = GOLD, belly = 0.12) => {
    const n = low ? 2 : 6, m = low ? 3 : 8, P = (i, j) => { const u = i / n, v = j / m, foot = 1 + 0.16 * (1 - Math.abs(2 * u - 1)) - 0.08; return [x0 + (x1 - x0) * u, y - h * v * foot, z + belly * Math.sin(v * 2.6 + u * 1.4) * v]; };
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) M.quad(P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), P(i, j), [0, 0.1, 1], j === m - 1 || i === 0 || i === n - 1 ? trim : color);
  };

  const B0 = {};
  // --- a waystone: a tall cut stone on its steps, runes lit in its face, a gilt cap ---
  B0.waystone = [({ stone, base }) => {
    const P = stone("plain"), A = stone("ashlar");
    P.block(0, -0.8, 0, 2.7, 1.02, 2.3, LIGHT, { r: 0.05 }), P.block(0, 0.22, 0, 2.0, 0.26, 1.6, LIGHT, { r: 0.04 }), round(A, [[-0.12, 3.75], [0.02, 0.48]], 1.3, 0.82, { color: STONE }), round(P, cutL([[-0.1, 4.02], [0.06, 3.98, 0.02], [0.06, 3.84, 0.03], [-0.12, 3.72]]), 1.3, 0.82, { color: LIGHT }), round(P, cutL([[0.0, 0.92], [0.14, 0.84, 0.03], [0.14, 0.48]]), 1.3, 0.82, { color: LIGHT });
    face(P, [[-0.55, 4.02, 0.31], [0.55, 4.02, 0.31], [0, 4.5, 0]], LIGHT), face(P, [[0.55, 4.02, -0.31], [-0.55, 4.02, -0.31], [0, 4.5, 0]], LIGHT), face(P, [[0.55, 4.02, 0.31], [0.55, 4.02, -0.31], [0, 4.5, 0]], LIGHT), face(P, [[-0.55, 4.02, -0.31], [-0.55, 4.02, 0.31], [0, 4.5, 0]], LIGHT), jewel(base, 0, 4.42, 0, 0.26, "#bfefff");
    for (const f of [1, -1]) {
      const z = f * 0.4, q = f > 0 ? 0 : Math.PI; hoop(base("gold"), 0, 0, 0, 0.31, 0.035, GOLD, pose(0, 3.12, z, q));
      for (const [y, w] of [[3.12, 0.2], [2.45, 0.46], [2.18, 0.3], [1.91, 0.46], [1.64, 0.22], [1.37, 0.4]]) base("glow").block(0, y - 0.03, z, w, 0.06, 0.05, "#7ae0ff", { r: 0.01, bottom: true });
      for (const s of [-1, 1]) base("gold").block(s * 0.42, 1.2, z, 0.035, 1.55, 0.04, GOLD, { r: 0.008 });
    }
    ringOf(4, (x, z, a, k) => rock(P, x * 1.8 + 0.3, 0.05, z * 1.6 + 0.2, 0.3, 0.2, 0.26, STONE, k + 2)), tufts(base("leaf"), 9, 1.9, 1.7, 5);
  }, ({ stone, base }) => { stone("plain").block(0, -0.4, 0, 2.5, 0.8, 2.1, LIGHT, { r: 0 }), round(stone("ashlar"), [[-0.12, 4.0], [0.02, 0.4]], 1.3, 0.82, { color: STONE }); for (const f of [1, -1]) base("glow").block(0, 1.4, f * 0.41, 0.3, 1.6, 0.03, "#7ae0ff", { r: 0 }); }];

  // --- a shrine: six columns and a small dome over a bowl of light ---
  B0.shrine = [({ stone, base }) => {
    const P = stone("plain"), Q = stone("marble"), R = 2.7, seg = low ? 24 : 40;
    for (const [q, y] of [[R + 0.75, 0], [R + 0.4, 0.14]]) { const p = cutL([[q - 0.6, y + 0.14], [q, y + 0.14, 0.02], [q, y ? y : -1]]); (p.r = q), P.lathe(0, 0, 0, p, { seg, color: LIGHT }); }
    for (const [a, b, c] of [[0, 0.95, GREEN], [0.95, 2.1, MARBLE], [2.1, 2.3, GREEN], [2.3, R + 0.1, "#d9c9a6"]]) { const p = [[a, 0.285], [b, 0.285]]; (p.r = (a + b) / 2 + 0.1), Q.lathe(0, 0, 0, p, { seg, color: c }); }
    const c = mesher(); column(c, "ionic", 3.3, 0.19, { half: false, low: true, color: MARBLE }); const cg = c.geo(); ringOf(6, (x, z, a) => Q.take(cg, null, pose(x * R * 0.9, 0.28, z * R * 0.9, a))), cg.dispose();
    const e = entablature(3.58, 0.62, 0.34).map(([o, y, f]) => [R * 0.9 + 0.16 + o, y, f]), i = entablature(3.58, 0.62, 0.2).map(([o, y, f]) => [R * 0.9 - 0.2 - o, y, f]).reverse(); (e.r = R), (i.r = R), P.lathe(0, 0, 0, e, { seg, color: LIGHT }), P.lathe(0, 0, 0, i, { seg, color: LIGHT }), P.lathe(0, 0, 0, [[R * 0.9 + 0.16, 3.6], [R * 0.9 - 0.2, 3.6]], { seg, color: STONE });
    B.dome((n) => (n === "slate" ? stone("slate") : base(n)), 2.35, 4.18, { k: 0.72, n: 8, color: "#cfd8d2" }), P.lathe(0, 0, 0, [[2.3, 4.2], [1.95, 4.75, 1], [1.2, 5.3, 1], [0.3, 5.55, 1]], { seg, color: "#e4ece6" });
    const p = [[0.42, 0.98], [0.46, 0.9, 1], [0.26, 0.76, 1], [0.2, 0.6, 1], [0.24, 0.4, 1], [0.44, 0.3]]; (p.r = 0.4), Q.lathe(0, 0, 0, p, { seg: 20, color: MARBLE }), base("gold").lathe(0, 0.98, 0, [[0.36, 0.2], [0.52, 0.24], [0.5, 0.16, 1], [0.24, 0]], { seg: 24, color: GOLD });
    base("glow").lathe(0, 1.18, 0, [[0, 0.52], [0.05, 0.38, 1], [0.13, 0.18, 1], [0.1, 0.05, 1], [0, 0]], { seg: 10, color: "#ffd67a" }), hoop(base("glow"), 0, 3.3, 0, 0.72, 0.028, "#e8b84a"), hoop(base("gold"), 0, 3.3, 0, 0.82, 0.03); // (up under the dome: a camera passes beneath it)
  }, ({ stone }) => { const P = stone("plain"), p = [[3.3, 0.28], [3.3, -0.6]]; (p.r = 3), P.lathe(0, 0, 0, p, { seg: 14, color: LIGHT }), ringOf(6, (x, z) => post(P, x * 2.4, 0.2, z * 2.4, 3.4, 0.2, MARBLE, 6)), P.lathe(0, 0, 0, [[2.7, 4.2], [2.7, 3.6]], { seg: 14, color: LIGHT }), stone("slate").lathe(0, 0, 0, [[0.1, 6.0], [1.5, 5.5, 1], [2.3, 4.2, 1]], { seg: 14, color: "#cfd8d2" }); }];

  // --- a beacon: a round tower with its bowl on top (the flame is art.js's: its holder's color) ---
  B0.beacon = [({ stone, base }) => {
    const A = stone("ashlar"), P = stone("plain"), seg = low ? 18 : 32, L = (M, p, r, color = LIGHT) => { p.r = r, M.lathe(0, 0, 0, p, { seg, color }); };
    L(P, cutL([[1.3, 0.34], [2.0, 0.34, 0.04], [2.0, -1.4]]), 2), L(A, [[0.96, 5.5], [1.24, 0.95, 1], [1.5, 0.34]], 1.2, STONE), L(P, [[1.2, 1.12], [1.33, 1.08, 1], [1.33, 0.94, 1], [1.24, 0.9]], 1.3), L(P, [[1.08, 3.3], [1.17, 3.26, 1], [1.17, 3.1, 1], [1.09, 3.06]], 1.1);
    L(P, [[1.5, 6.02], [1.5, 5.78, 1], [1.38, 5.7, 1], [1.12, 5.44, 1], [0.97, 5.36]], 1.3), ringOf(10, (x, z, a) => P.block(x * 1.17, 5.18, z * 1.17, 0.24, 0.5, 0.42, LIGHT, { ry: a, r: 0.05, bottom: true })), L(P, [[0, 6.02], [1.5, 6.02]], 1), ringOf(8, (x, z, a) => P.block(x * 1.34, 6.02, z * 1.34, 0.62, 0.52, 0.28, LIGHT, { ry: a, r: 0.04 }));
    const d = mesher(); arch(d, 0.42, 1.1, { ring: 0.2, deep: 0.3, n: 7, out: 0.08, color: LIGHT, inner: DEEP, low }); const g = d.geo(); P.take(g, null, pose(0, 0.36, 1.32, 0, 1, -0.08)), g.dispose(), base("wood").block(0, 0.36, 1.18, 0.86, 1.4, 0.2, GREEN, { r: 0.02 }); for (const s of [-1, 1]) base("gold").block(s * 0.2, 0.9, 1.29, 0.3, 0.05, 0.04, GOLD, { r: 0.01 });
    for (const [a, y] of [[0.6, 2.2], [2.4, 3.9], [-1.4, 2.5], [Math.PI, 4.3]]) { const r = 1.24 - (y - 0.95) * 0.061; base("goods").block(Math.sin(a) * r, y, Math.cos(a) * r, 0.16, 0.7, 0.1, "#11171a", { ry: a, r: 0.01, bottom: true }), P.block(Math.sin(a) * r, y - 0.12, Math.cos(a) * r, 0.42, 0.1, 0.24, LIGHT, { ry: a, r: 0.02, bottom: true }); }
    base("iron").lathe(0, 6.02, 0, [[0.2, 0.95], [0.16, 0.5, 1], [0.34, 0.08, 1], [0.4, 0]], { seg: 16, color: IRON }), base("gold").lathe(0, 6.9, 0, [[0.78, 0.62], [0.98, 0.74], [1.02, 0.66, 1], [0.86, 0.34, 1], [0.42, 0.06, 1], [0.2, 0]], { seg: 28, color: "#c99a45" }), base("goods").lathe(0, 7.4, 0, [[0, 0.12], [0.8, 0]], { seg: 14, color: SOOT }), ringOf(8, (x, z, a) => base("gold").block(x * 0.98, 7.34, z * 0.98, 0.1, 0.34, 0.06, GOLD, { ry: a, r: 0.02 })); ivy(base("leaf"), 0, 0.72, 1.5, 2.3, 0, 26, 9);
  }, ({ stone, base }) => { const A = stone("ashlar"), q = (p) => ((p.r = 1.2), p); A.lathe(0, 0, 0, q([[0.96, 5.5], [1.24, 0.6, 1], [1.8, -0.8]]), { seg: 10, color: STONE }), stone("plain").lathe(0, 0, 0, q([[0, 6.4], [1.5, 6.4], [1.4, 5.6, 1], [0.97, 5.3]]), { seg: 10, color: LIGHT }), base("gold").lathe(0, 6.4, 0, [[0, 1.1], [0.98, 1.2], [0.3, 0.3], [0.2, 0]], { seg: 10, color: "#c99a45" }); }];

  // --- a camp: its fire in a ring of stones, a pot over it, logs to sit on; and its tents ---
  B0.fire = [({ base, stone }) => {
    const W = base("wood"), G = base("goods"); G.lathe(0, 0, 0, [[0, 0.05], [0.8, 0.03], [1.05, -0.05]], { seg: 16, color: "#2a211b" });
    ringOf(11, (x, z, a, k) => rock(stone("plain"), x * 0.92, 0.1, z * 0.92, 0.2 + (k % 3) * 0.035, 0.17, 0.18, STONE, k + 1)); for (let k = 0; k < 5; k++) { const a = k * 1.26; plank(base, [Math.cos(a) * 0.62, 0.06, Math.sin(a) * 0.62], [-Math.cos(a) * 0.08, 0.5, -Math.sin(a) * 0.08], 0.14, 0.13, k % 2 ? DARK : "#3a2a20"); }
    for (let k = 0; k < 7; k++) base("glow").take(new THREE.IcosahedronGeometry(0.07, 0), k % 2 ? "#ff7a22" : "#ffb347", pose(Math.cos(k * 2.4) * 0.3, 0.1, Math.sin(k * 2.4) * 0.3, k));
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU + 0.5; plank(base, [Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05], [Math.cos(a) * -0.1, 2.15, Math.sin(a) * -0.1], 0.07, 0.07, OAK); } base("metal").lathe(0, 1.28, 0, [[0.012, 0.75], [0.012, 0.36]], { seg: 5, color: "#4b5250" }), base("metal").lathe(0, 1.05, 0, [[0.27, 0.36], [0.3, 0.38], [0.29, 0.33, 1], [0.34, 0.16, 1], [0.24, 0.02, 1], [0, 0]], { seg: 18, color: "#3c4240" }), G.lathe(0, 1.05, 0, [[0, 0.32], [0.28, 0.32]], { seg: 14, color: "#8a4b22" });
    for (const a of [0.2, 2.5, 4.4]) { const c = Math.cos(a), s = Math.sin(a), g = new THREE.CylinderGeometry(0.21, 0.23, 1.7, 11).rotateZ(Math.PI / 2); W.take(g, "#6a4a33", pose(c * 2.3, 0.2, s * 2.3, -a + Math.PI / 2)), g.dispose(); for (const e of [-1, 1]) { const q = new THREE.CircleGeometry(0.2, 11).rotateY((e * Math.PI) / 2).translate(e * 0.856, 0, 0); G.take(q, "#d9b583", pose(c * 2.3, 0.2, s * 2.3, -a + Math.PI / 2)), q.dispose(); } }
  }];
  B0.tent = [({ base, cloth }) => { // a bell tent: twelve gores sagging between their seams, a low wall, the door tied back
    const C = base("petal"), T = cloth("petal"), n = 12, R = 2.15, H = 3.25, wall = 0.72, up = low ? 3 : 7, P = (a, v) => { const f = ((a / TAU) * n) % 1, sag = 0.05 * Math.sin(f * Math.PI) * Math.sin(v * Math.PI), r = v <= 0 ? R + 0.05 : R * (1 - v) ** 1.12 + 0.05 - sag; return [Math.sin(a) * r, v <= 0 ? wall + v * wall : wall + (H - wall) * v - sag, Math.cos(a) * r]; };
    for (let k = 0; k < n; k++) for (let i = 0, m = low ? 1 : 3; i < m; i++) { const a0 = ((k + i / m) / n) * TAU + TAU / 24, a1 = ((k + (i + 1) / m) / n) * TAU + TAU / 24, no = [Math.sin((a0 + a1) / 2), 0.62, Math.cos((a0 + a1) / 2)], open = k === n - 1; for (let j = open ? 2 : 0; j < up; j++) (k % 3 === 0 ? T : C).quad(P(a0, j / up), P(a1, j / up), P(a1, (j + 1) / up), P(a0, (j + 1) / up), no, k % 3 === 0 ? "#ffffff" : CANVAS); if (!open) C.quad(P(a0, -1), P(a1, -1), P(a1, 0), P(a0, 0), [no[0], 0, no[2]], HIDE); T.quad([P(a0, 0)[0] * 1.03, wall - 0.16, P(a0, 0)[2] * 1.03], [P(a1, 0)[0] * 1.03, wall - 0.16, P(a1, 0)[2] * 1.03], P(a1, 0.02), P(a0, 0.02), [no[0], 0.1, no[2]], "#ffffff"); }
    for (const e of [-1, 1]) { const a = (e * TAU) / 24, p = P(a, 0), q = P(a, 2 / up); T.quad([p[0], 0, p[2]], [p[0] + e * 0.42, 0.05, p[2] + 0.16], [q[0] + e * 0.1, q[1] - 0.12, q[2] + 0.16], q, [0, 0.1, 1], "#ffffff"); }
    base("goods").lathe(0, 0, 0, [[0, 0.03], [R, 0.02]], { seg: 18, color: "#5a4632" }), base("goods").take(new THREE.BoxGeometry(0.8, 0.12, 1.7).translate(-0.8, 0.12, -0.5), "#9a4a34"), base("goods").take(new THREE.BoxGeometry(0.7, 0.16, 0.36).translate(-0.8, 0.22, -1.1), CANVAS);
    post(base("wood"), 0, 0, 0, H + 0.95, 0.06, OAK), finial(base, 0, H + 0.93, 0, 0.35), T.tri(T.vert([0.05, H + 0.88, 0], [0, 0, 1], [0, 0], [0, 9, 9], "#ffffff"), T.vert([0.05, H + 0.42, 0], [0, 0, 1], [0, 0], [0, 9, 9], "#ffffff"), T.vert([0.95, H + 0.62, 0.12], [0, 0, 1], [0, 0], [0, 9, 9], "#ffffff"), [0, 0, 1]);
    for (let k = 0; k < 8; k++) { const a = ((k + 0.5) / 8) * TAU, s = Math.sin(a), c = Math.cos(a); tube(base("goods"), [[s * R, wall, c * R], [s * (R + 0.55), wall * 0.45, c * (R + 0.55)], [s * (R + 1.05), 0.06, c * (R + 1.05)]], 0.014, ROPE, 4, 4), post(base("wood"), s * (R + 1.07), -0.1, c * (R + 1.07), 0.28, 0.035, DARK, 6); }
  }, ({ base, cloth }) => { base("petal").lathe(0, 0, 0, [[0.05, 3.25], [0.95, 1.9, 1], [2.15, 0.72], [2.2, 0]], { seg: 12, color: CANVAS }), cloth("petal").lathe(0, 0, 0, [[2.2, 0.8], [2.24, 0.52]], { seg: 12, color: "#ffffff" }); }];

  // --- a trading post, and a trader's covered wagon ---
  const canopy = (M, w, d, y0, y1, z, colors, n = 9) => { for (let k = 0; k < n; k++) { const x0 = -w / 2 + (k * w) / n, x1 = x0 + w / n, c = colors[k % 2], N = low ? 1 : 4; for (let j = 0; j < N; j++) { const P = (x, v) => [x, y1 + (y0 - y1) * v - 0.14 * Math.sin(v * Math.PI), z - d / 2 + d * v]; M.quad(P(x0, (j + 1) / N), P(x1, (j + 1) / N), P(x1, j / N), P(x0, j / N), [0, 1, 0.3], c); } for (let i = 0; i < 4; i++) { const h = (u) => 0.16 + 0.22 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)), a = x0 + ((x1 - x0) * i) / 4, b = x0 + ((x1 - x0) * (i + 1)) / 4; M.quad([a, y0 - h(i / 4), z + d / 2 + 0.02], [b, y0 - h((i + 1) / 4), z + d / 2 + 0.02], [b, y0, z + d / 2], [a, y0, z + d / 2], [0, 0, 1], c); } } };
  const barrel = (M, x, y, z, s = 1, color = OAK) => { M("wood").lathe(x, y, z, [[0, 0.86], [0.27, 0.86], [0.29, 0.92], [0.31, 0.92], [0.37, 0.62, 1], [0.385, 0.46, 1], [0.37, 0.3, 1], [0.31, 0]].map(([a, b, c]) => [a * s, b * s, c]), { seg: 16, color }); for (const h of [0.12, 0.32, 0.6, 0.8]) { const r = h < 0.2 || h > 0.7 ? 0.35 : 0.388; M("metal").lathe(x, y + h * s, z, [[r * s, 0.05 * s], [r * s, 0]], { seg: 16, color: "#5d6664" }); } };
  const crate = (M, x, y, z, s, yaw = 0) => { const W = M("wood"); W.block(x, y, z, s, s * 0.96, s, OAK, { ry: yaw, r: 0.01, bottom: true }); for (let k = 0; k < 4; k++) { const a = yaw + (k * Math.PI) / 2, u = Math.sin(a), v = Math.cos(a); for (const h of [0, 0.86]) W.block(x + u * s * 0.51, y + h * s, z + v * s * 0.51, s * 1.06, s * 0.14, 0.05, DARK, { ry: a, r: 0.01, bottom: true }); } };
  B0.post = [({ base, cloth }) => {
    const F = boothOf({ w: 3.4, d: 2.2, h: 3.5, seed: 41 }); F(base), canopy(cloth("petal"), 3.9, 2.9, 2.75, 3.5, 0.3, ["#ffffff", "#ffffff"].map((c, k) => (k ? "#e9dfc8" : c)));
    const W = base("wood"), G = base("goods"); for (const s of [-1, 1]) post(W, 2.55 + s * 0.62, -0.3, 0.7, 2.5, 0.06, DARK); W.block(2.55, 0.95, 0.7, 1.4, 1.1, 0.08, DARK, { r: 0.02, bottom: true }), G.block(2.55, 1.04, 0.75, 1.22, 0.92, 0.03, "#26332d", { r: 0.005, bottom: true }); // (what things go for, in chalk)
    for (let k = 0; k < 4; k++) G.block(2.33, 1.74 - k * 0.2, 0.77, 0.5 - (k % 2) * 0.1, 0.035, 0.012, "#e8e6da", { r: 0.002, bottom: true }), G.block(2.92, 1.74 - k * 0.2, 0.77, 0.2 + (k % 3) * 0.05, 0.035, 0.012, k % 2 ? "#b9e08a" : "#f0c96a", { r: 0.002, bottom: true });
    barrel(base, -2.2, 0, 0.5), crate(base, -2.25, 0, -0.45, 0.7, 0.3), crate(base, -2.2, 0.68, -0.42, 0.5, 0.9), tufts(base("leaf"), 8, 2.6, 1.8, 3);
  }];
  const wheel = (base, r, m = pose(0, 0, 0)) => { // (its axle along z)
    const t = new THREE.TorusGeometry(r - 0.05, 0.055, 6, low ? 14 : 26), i = new THREE.TorusGeometry(r - 0.005, 0.02, 5, low ? 14 : 26), h = new THREE.CylinderGeometry(0.1, 0.12, 0.2, 12).rotateX(Math.PI / 2), q = mesher();
    base("wood").take(t, "#6a4a33", m), base("metal").take(i, "#5d6664", m), base("gold").take(h, GOLD, m); for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; plank(q, [0, 0, 0], [Math.cos(a) * (r - 0.06), Math.sin(a) * (r - 0.06), 0], 0.05, 0.045, OAK); }
    const g = q.geo(); base("wood").take(g, null, m); for (const o of [t, i, h, g]) o.dispose();
  };
  const WHEELS = [[-1.05, 0.62], [1.05, 0.52]];
  const wagon = ({ base, cloth }, stands = true) => {
    const W = base("wood"), C = base("petal"), L = 3.3, w = 1.7, y = 0.95; W.block(0, y, 0, L, 0.14, w, OAK, { r: 0.015, bottom: true }); for (const s of [-1, 1]) { for (let k = 0; k < 3; k++) W.block(0, y + 0.18 + k * 0.23, s * (w / 2 + 0.06), L + 0.05, 0.2, 0.06, k % 2 ? GREEN : "#2a5a44", { r: 0.012, bottom: true }); for (let k = 0; k < 4; k++) W.block(-L / 2 + 0.2 + (k * (L - 0.4)) / 3, y - 0.05, s * (w / 2 + 0.12), 0.09, 0.95, 0.07, DARK, { r: 0.01, bottom: true }); } for (const s of [-1, 1]) for (let k = 0; k < 3; k++) W.block(s * (L / 2 + 0.03), y + 0.18 + k * 0.23, 0, 0.06, 0.2, w, k % 2 ? GREEN : "#2a5a44", { r: 0.012, bottom: true });
    for (const [x, r] of WHEELS) { plank(base, [x, r, -w / 2 - 0.3], [x, r, w / 2 + 0.3], 0.1, 0.1, DARK); if (stands) for (const s of [-1, 1]) wheel(base, r, pose(x, r, s * (w / 2 + 0.26))); }
    const N = low ? 6 : 14, H = (a) => [Math.cos(a) * (w / 2 + 0.1), y + 0.82 + Math.sin(a) * 1.35], gores = low ? 4 : 12; for (let i = 0; i < gores; i++) for (let k = 0; k < N; k++) { const P = (q, u) => { const a = (q / N) * Math.PI, [z, h] = H(a), sag = 0.05 * Math.sin((((u * 4) / gores) % 1) * Math.PI); return [-L / 2 - 0.12 + ((L + 0.24) * u) / gores, h - sag * Math.sin(a), z * (1 - sag * 0.4)]; }, a = ((k + 0.5) / N) * Math.PI, edge = i === 0 || i === gores - 1; (edge ? cloth("petal") : C).quad(P(k + 1, i), P(k, i), P(k, i + 1), P(k + 1, i + 1), [0, Math.sin(a), Math.cos(a)], edge ? "#ffffff" : CANVAS); }
    for (let i = 0; i <= 4; i++) { const pts = []; for (let k = 0; k <= 8; k++) { const [z, h] = H((k / 8) * Math.PI); pts.push([-L / 2 + (L * i) / 4, h - 0.04, z * 0.97]); } tube(base("wood"), pts, 0.028, DARK, 16, 5); }
    for (const s of [-1, 1]) plank(base, [L / 2, y - 0.05, s * 0.5], [L / 2 + 2.0, 0.35, s * 0.42], 0.1, 0.09, DARK); if (stands) W.block(L / 2 + 1.2, 0.0, 0, 0.12, 0.62, 0.12, DARK, { r: 0.01 });
    if (stands) W.block(0, y + 0.42, w / 2 + 0.62, 2.5, 0.07, 0.8, OAK, { r: 0.015, bottom: true }); if (stands) { for (const s of [-1, 1]) plank(base, [s * 1.15, y + 0.42, w / 2 + 0.95], [s * 1.15, 0.0, w / 2 + 0.98], 0.07, 0.07, DARK); B.goods(base, 2.3, y + 0.49, w / 2 + 0.62, 0.55, 77), barrel(base, -2.15, 0, 0.6, 0.9), crate(base, -2.1, 0, -0.4, 0.62, 0.4); } else W.block(L / 2 + 0.28, y + 0.36, 0, 0.5, 0.09, w - 0.1, OAK, { r: 0.015, bottom: true });
    tube(base("iron"), [[L / 2 + 0.1, y + 1.9, 0.6], [L / 2 + 0.42, y + 2.0, 0.6], [L / 2 + 0.5, y + 1.86, 0.6]], 0.02, IRON, 6, 5), base("lamp").lathe(L / 2 + 0.5, y + 1.52, 0.6, [[0.1, 0.24], [0.07, 0]], { seg: 6 }), base("iron").lathe(L / 2 + 0.5, y + 1.52, 0.6, [[0.02, 0.36], [0.13, 0.25], [0.13, 0.22]], { seg: 6, color: IRON });
  };
  B0.merchant = [(T) => wagon(T)], B0.cart = [(T) => wagon(T, false)], B0["wheel:0"] = [({ base }) => wheel(base, WHEELS[0][1])], B0["wheel:1"] = [({ base }) => wheel(base, WHEELS[1][1])];

  // --- The Ascendant Gate: a carved ring at the end of the world, a door of light in it ---
  B0.ascendant = [({ base }) => {
    const Q = base("marble"), P = base("plain"), G = base("gold"), R = 8.9, y = 10.9, up = pose(0, y, 0, Math.PI / 2), seg = low ? 48 : 110;
    P.block(0, -2.5, 0, 9.5, 2.9, 25, LIGHT, { r: 0.08 }), P.block(0, 0.4, 0, 7.4, 0.42, 22.6, LIGHT, { r: 0.06 }), P.block(0, 0.82, 0, 5.4, 0.42, 20.4, LIGHT, { r: 0.06 });
    const sec = new THREE.TorusGeometry(R, 1.05, 4, seg).rotateZ(0), t2 = new THREE.TorusGeometry(R, 0.8, 12, seg); Q.take(t2, MARBLE, up), P.take(sec, LIGHT, up), sec.dispose(), t2.dispose();
    for (const [r, t] of [[R - 0.92, 0.12], [R + 1.0, 0.13]]) for (const s of [-0.42, 0.42]) hoop(G, 0, 0, 0, r, t, GOLD, pose(s, y, 0, Math.PI / 2));
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, z = Math.cos(a) * R, h = y + Math.sin(a) * R; for (const s of [-1, 1]) G.take(new THREE.TorusGeometry(0.5, 0.07, 6, 22), GOLD, pose(s * 1.02, h, z, Math.PI / 2)), base("gem").take(new THREE.OctahedronGeometry(0.36), "#fff4b0", pose(s * 1.04, h, z, 0.4)); }
    for (const s of [-1, 1]) { P.block(0, 1.2, s * 9.2, 3.4, 4.6, 3.2, LIGHT, { r: 0.08 }), P.block(0, 5.8, s * 9.2, 3.9, 0.5, 3.7, LIGHT, { r: 0.06 }), finial(base, 0, 6.3, s * 10.3, 1.4); for (const f of [-1, 1]) base("glow").block(f * 1.72, 2.0, s * 9.2, 0.05, 3.0, 0.4, "#9fe0ff", { r: 0.01 }); }
    base("glow").take(new THREE.CircleGeometry(R - 0.95, seg).rotateY(Math.PI / 2), "#9fe0ff", pose(0, y, 0)), base("glow").take(new THREE.CircleGeometry(R - 0.95, seg).rotateY(-Math.PI / 2), "#9fe0ff", pose(0, y, 0)); jewel(base, 0, y + R + 0.9, 0, 1.1, "#fff4b0");
  }];

  // --- what each skill gathers at ---
  B0["node:hashing"] = [({ base }) => { const P = base("plain"); rock(P, 0, 0.12, 0, 0.8, 0.46, 0.68, "#8b8790", 3), rock(P, 0.62, 0.06, 0.34, 0.36, 0.28, 0.32, "#7c7882", 5), rock(P, -0.58, 0.04, -0.3, 0.32, 0.24, 0.36, "#94909a", 8), crag(P, -0.32, 0.1, 0.24, 0.24, 0.62, "#827e88", 2, 0.2, 0.3); }];
  B0["node:farming"] = [({ base }) => { base("goods").take(new THREE.SphereGeometry(1, 16, 6, 0, TAU, 0, Math.PI / 2).scale(0.8, 0.2, 0.8), "#5a4028", pose(0, -0.03, 0)); for (let k = 0; k < 12; k++) { const a = k * 2.4, d = 0.16 + k * 0.022; spray(base("leaf"), Math.cos(a) * d, 0.26 - k * 0.006, Math.sin(a) * d, [Math.cos(a) * (0.4 + k * 0.08), 1, Math.sin(a) * (0.4 + k * 0.08)], 0.5, leaves[k % 3], 1.05); } }];
  B0["node:fishing"] = [({ base }) => { post(base("wood"), 0, -0.4, 0, 1.35, 0.07, DARK), plank(base, [0, 0.8, 0], [0.95, 1.95, 0.42], 0.045, 0.045, OAK), base("metal").take(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 14).rotateZ(Math.PI / 2), "#7a8482", pose(0.14, 0.9, 0.05)), tube(base("goods"), [[0.95, 1.95, 0.42], [0.98, 1.0, 0.46], [0.9, 0.08, 0.4]], 0.006, "#e8e6da", 6, 3), barrel(base, -0.5, -0.05, 0.2, 0.62); }];
  B0["node:validating"] = [({ base }) => { const P = base("plain"); P.block(0, -0.5, 0, 1.25, 0.64, 1.25, LIGHT, { r: 0.04 }), round(P, cutL([[0.12, 0.86], [0.16, 0.78, 0.02], [0, 0.7, 0], [0.02, 0.2], [0.14, 0.14]]), 0.72, 0.72, { color: STONE }), P.block(0, 0.7, 0, 0.9, 0.16, 0.9, LIGHT, { r: 0.03 }), hoop(base("gold"), 0, 0.88, 0, 0.34, 0.03); for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; base("glow").block(Math.sin(a) * 0.375, 0.32, Math.cos(a) * 0.375, 0.26, 0.05, 0.02, "#5affc8", { ry: a, r: 0.004, bottom: true }); } }];
  B0["node:bridging"] = [({ base }) => { for (const s of [-1, 1]) { const P = base("plain"); P.block(s * 0.6, -0.5, 0, 0.42, 0.62, 0.42, LIGHT, { r: 0.03 }); const g = mesher(); round(g, [[-0.03, 1.12], [0, 0.12]], 0.28, 0.28, { color: STONE }); const q = g.geo(); P.take(q, null, pose(s * 0.6, 0, 0)), q.dispose(), P.block(s * 0.6, 1.1, 0, 0.38, 0.12, 0.38, LIGHT, { r: 0.03, bottom: true }), finial(base, s * 0.6, 1.2, 0, 0.3); } }];
  B0["node:warding"] = [({ base }) => { base("wood").lathe(0, -0.2, 0, [[0.06, 1.1], [0.05, 0.5, 1], [0.13, 0.36, 1], [0.22, 0.26], [0.24, 0]], { seg: 12, color: DARK }); const g = mesher(); g.block(0, 0, 0, 0.72, 0.05, 0.5, OAK, { r: 0.012, bottom: true }), g.block(0, 0.05, 0.24, 0.72, 0.05, 0.03, DARK, { r: 0.008 }); const q = g.geo(); base("wood").take(q, null, pose(0, 0.9, 0.04, 0, 1, 0.5)), q.dispose(); for (const s of [-1, 1]) { const b = mesher(); b.block(0, 0, 0, 0.29, 0.05, 0.38, "#efe6cd", { r: 0.012 }); for (let k = 0; k < 5; k++) b.block(0, 0.05, -0.13 + k * 0.06, 0.2, 0.003, 0.014, "#6a5a48", { r: 0 }); const e = b.geo(); base("goods").take(e, null, pose(s * 0.15, 0.96, 0.02, 0, 1, 0.5, s * 0.07)), e.dispose(); } }];
  B0["node:trading"] = [({ base }) => { crate(base, 0, 0, 0, 0.62), crate(base, 0.56, 0, 0.34, 0.42, 0.5), barrel(base, -0.62, 0, 0.12, 0.7), post(base("wood"), -0.3, 0.55, -0.22, 1.15, 0.03, DARK, 7), base("petal").quad([-0.27, 1.32, -0.22], [0.3, 1.4, -0.16], [0.3, 1.6, -0.16], [-0.27, 1.66, -0.22], [0, 0, 1], GOLD); }];
  B0["node:spirit"] = [({ base }) => { ringOf(7, (x, z, a, k) => { crag(base("plain"), x * 0.72, -0.08, z * 0.72, 0.14, 0.42 + (k % 3) * 0.1, "#8f9a88", k + 1, z * 0.12, -x * 0.12); }); base("goods").lathe(0, 0, 0, [[0, 0.05], [0.62, 0.03]], { seg: 18, color: "#4f6a3a" }), hoop(base("glow"), 0, 0.07, 0, 0.44, 0.012, "#c8f7d2"), tufts(base("leaf"), 9, 0.66, 0.66, 12); }];

  // --- a watchtower: round, battered, a timber gallery under a tall cap ---
  B0.tower = [({ stone, base, cloth }) => {
    const A = stone("ashlar"), P = stone("plain"), W = base("wood"), seg = low ? 20 : 40, L = (M, p, r, color = LIGHT) => { p.r = r, M.lathe(0, 0, 0, p, { seg, color }); };
    L(P, cutL([[2.3, 0.7], [3.3, 0.7, 0.05], [3.3, -2.5]]), 3.2), L(A, [[1.62, 11], [2.1, 1.3, 1], [2.7, 0.7]], 2, STONE); for (const y of [1.5, 4.7, 8.1]) { const r = 2.1 - (y - 1.3) * 0.0495; L(P, [[r, y + 0.26], [r + 0.13, y + 0.2, 1], [r + 0.13, y + 0.02, 1], [r - 0.01, y - 0.04]], r); }
    const d = mesher(); arch(d, 0.62, 1.5, { ring: 0.28, deep: 0.45, n: 9, out: 0.1, color: LIGHT, inner: DEEP, low }); const g = d.geo(); P.take(g, null, pose(0, 0.7, 2.24, 0, 1, -0.05)), g.dispose(), W.block(0, 0.7, 2.02, 1.24, 2.0, 0.3, GREEN, { r: 0.02 }); for (const y of [1.1, 2.0]) base("iron").block(0, y, 2.18, 1.0, 0.07, 0.04, IRON, { r: 0.01, bottom: true }); for (const [k, y] of [[0.7, -0.4], [0, 0.18]]) P.block(0, y, 3.3 + k, 2.0 + k, k ? 0.62 : 0.34, 1.0, LIGHT, { r: 0.04 });
    for (const [a, y] of [[0.0, 5.6], [2.1, 6.4], [-2.1, 3.4], [1.0, 9.0], [Math.PI, 7.2]]) { const r = 2.1 - (y - 1.3) * 0.0495; base("goods").block(Math.sin(a) * r, y, Math.cos(a) * r, 0.24, 1.1, 0.12, "#11171a", { ry: a, r: 0.01, bottom: true }), P.block(Math.sin(a) * r, y - 0.16, Math.cos(a) * r, 0.62, 0.14, 0.3, LIGHT, { ry: a, r: 0.02, bottom: true }), P.block(Math.sin(a) * r, y + 1.1, Math.cos(a) * r, 0.62, 0.2, 0.24, LIGHT, { ry: a, r: 0.02, bottom: true }); }
    ringOf(12, (x, z) => plank(base, [x * 1.6, 9.9, z * 1.6], [x * 2.7, 11.35, z * 2.7], 0.17, 0.17, DARK)), W.lathe(0, 11.3, 0, [[0, 0.3], [3.0, 0.3], [3.05, 0.02], [1.5, 0]], { seg, color: OAK }), ringOf(8, (x, z, a) => { post(W, x * 2.72, 11.6, z * 2.72, 3.1, 0.09, DARK), plank(base, [x * 2.72, 13.9, z * 2.72], [Math.sin(a + 0.26) * 2.72, 14.6, Math.cos(a + 0.26) * 2.72], 0.1, 0.09, DARK); });
    for (const y of [12.1, 12.62]) hoop(W, 0, y, 0, 2.74, 0.055, OAK); ringOf(low ? 16 : 40, (x, z) => post(W, x * 2.74, 11.6, z * 2.74, 1.0, 0.035, OAK, 5)); W.lathe(0, 14.6, 0, [[2.85, 0.22], [2.85, 0], [2.55, 0]], { seg, color: DARK });
    const roof = [[0.06, 19.1], [0.75, 17.6, 1], [1.7, 16.1, 1], [2.75, 15.05, 1], [3.45, 14.62]]; (roof.r = 2.2), cloth("slate").lathe(0, 0, 0, roof, { seg, color: "#e6e6e6" }), W.lathe(0, 0, 0, [[3.45, 14.62], [3.4, 14.5], [2.6, 14.62]], { seg, color: DARK }), W.lathe(0, 0, 0, [[2.8, 14.6], [0, 15.6]], { seg, color: OAK }), finial(base, 0, 18.95, 0, 1), post(base("iron"), 0, 19.4, 0, 1.8, 0.035, IRON, 6), banner(cloth("petal"), 0.05, 1.35, 21.05, 0, 0.62, "#ffffff", "#ffffff", 0.2);
    banner(cloth("petal"), -0.55, 0.55, 10.6, 1.98, 3.6, "#ffffff", GOLD, 0.1), plank(base, [-0.7, 10.66, 1.98], [0.7, 10.66, 1.98], 0.08, 0.08, DARK), base("iron").lathe(0, 13.0, 0, [[0.03, 1.7], [0.03, 0.62], [0.32, 0.5, 1], [0.32, 0.46]], { seg: 8, color: IRON }), base("lamp").lathe(0, 13.0, 0, [[0.27, 0.46], [0.2, 0]], { seg: 8 }), ivy(base("leaf"), 0.8, 1.7, 2.6, 4.6, 0.5, 60, 4), rubble(P, 5, 4.4, 4.2, 8), tufts(base("leaf"), 18, 4.2, 4.2, 6);
  }, ({ stone, cloth, base }) => { const A = stone("ashlar"), s = [[1.62, 11.3], [2.1, 1.3, 1], [3.2, -1]]; (s.r = 2), A.lathe(0, 0, 0, s, { seg: 10, color: STONE }), base("wood").lathe(0, 11.3, 0, [[2.9, 3.3], [2.9, 0], [1.5, -1.2]], { seg: 10, color: DARK }); const r = [[0.06, 19.1], [1.7, 16.1, 1], [3.45, 14.5]]; (r.r = 2.2), cloth("slate").lathe(0, 0, 0, r, { seg: 10, color: "#e6e6e6" }); }];

  // --- ruins: the shell of a long hall; a round temple ---
  const relic = (T, y) => { hoop(T.base("gold"), 0, 0, 0, 0.62, 0.045, GOLD, pose(0, y, 0, 0.4, 1, 0.3)), hoop(T.base("glow"), 0, y, 0, 0.5, 0.014, "#fff4c0"), crystal(T.cloth("gem"), 0, y - 0.5, 0, 0.2, 1.0, "#ffffff", 0.3); };
  const pillar = (T, x, z, h, r, seed) => { const P = T.stone("plain"), Q = T.stone("marble"); P.block(x, -0.5, z, r * 2.9, 0.78, r * 2.9, LIGHT, { r: 0.04 }), Q.lathe(x, 0.28, z, [[r * 1.02, 0.2], [r * 1.3, 0.14, 1], [r * 1.3, 0.05, 1], [r * 1.35, 0]], { seg: 20, color: MARBLE }); const n = Math.max(1, Math.round((h - 0.5) / 0.95)); for (let k = 0; k < n; k++) { const q = (h - 0.48) / n, a = rnd(seed * 7 + k), p = [[r * (1 - 0.02 * k), q - 0.02], [r * (1.01 - 0.02 * k), q - 0.05], [r * (1.02 - 0.02 * k), 0.03], [r * (1.01 - 0.02 * k), 0]]; (p.r = r), Q.lathe(x + (a() - 0.5) * 0.05, 0.48 + k * q, z + (a() - 0.5) * 0.05, p, { seg: low ? 12 : 20, color: MARBLE, flutes: low ? 0 : 16 }), k === n - 1 && Q.lathe(x, 0.48 + (k + 1) * q - 0.03, z, [[0, 0.08], [r * 0.6, 0.05], [r * 0.98, 0]], { seg: 12, color: LIGHT }); } };
  const drum = (M, x, z, r, l, yaw, seed) => { const g = new THREE.CylinderGeometry(r, r * 1.02, l, low ? 12 : 22).rotateZ(Math.PI / 2); M.take(g, MARBLE, pose(x, r * 0.82, z, yaw + seed * 0.1)), g.dispose(); };
  const flags = (M, w, d, y, seed, r2 = 0) => { const r = rnd(seed), s = 1.12; for (let x = -w / 2 + s / 2; x < w / 2; x += s) for (let z = -d / 2 + s / 2; z < d / 2; z += s) { if ((r2 && Math.hypot(x, z) > r2) || r() < 0.13) continue; const g = mesher(); g.block(0, -0.25, 0, s - 0.05, 0.25, s - 0.05, ["#d6c9ae", "#e0d5be", "#cdbfa3"][Math.floor(r() * 3)], { r: 0.035 }); const e = g.geo(); M.take(e, null, pose(x, y + (r() - 0.5) * 0.05, z, 0, 1, (r() - 0.5) * 0.05, (r() - 0.5) * 0.05)), e.dispose(); } };
  B0.ruinHall = [(T) => {
    const { stone, base } = T, P = stone("plain"), A = stone("ashlar"), V = base("leaf"); base("goods").block(0, -1.6, 0, 19.4, 1.62, 13.4, "#4a4132", { r: 0.1 }), flags(P, 18, 11.6, 0.16, 5);
    const W = [[-6.2, -6, 6.6, 5.8, 0], [1.2, -6, 4.8, 3.4, 0], [6.6, -6, 5.6, 4.8, 0], [-9.2, -2.4, 6.2, 5.2, Math.PI / 2], [-9.2, 3.8, 4.2, 2.2, Math.PI / 2], [9.2, -3.6, 4.6, 4.0, Math.PI / 2], [9.2, 2.6, 2.8, 6.2, Math.PI / 2], [-6.4, 6, 5.4, 4.4, 0], [6.8, 6, 4.6, 2.8, 0]]; W.forEach(([x, z, l, h, ry], k) => (broken(A, x, z, l, h, ry, k * 5 + 3), ivy(V, x, z, l, h * 0.7, ry, 34, k + 21)));
    for (const s of [-1, 1]) P.block(s * 2.4, -0.5, 6, 1.5, 0.9, 1.5, LIGHT, { r: 0.05 }), P.block(s * 2.4, 0.4, 6, 1.15, 4.0, 1.15, STONE, { r: 0.05 }), P.block(s * 2.4, 4.4, 6, 1.5, 0.3, 1.45, LIGHT, { r: 0.04, bottom: true });
    const d = mesher(); arch(d, 1.82, 0, { ring: 0.7, deep: 0.9, n: 13, out: 0.2, color: LIGHT, inner: DEEP, low }); const g = d.geo(); P.take(g, null, pose(0, 4.7, 6.4)), P.take(g, null, pose(0, 4.7, 5.6, Math.PI)), g.dispose();
    [5.2, 2.2, 3.8, 1.2].forEach((h, k) => pillar(T, -5.4 + k * 3.6, -1.6, h, 0.42, k + 1)); for (let k = 0; k < 4; k++) drum(stone("marble"), -3.9 + k * 1.05, 2.2 + k * 0.32, 0.42, 0.92, -0.3, k); rubble(P, 20, 8.4, 5.0, 31), plank(base, [0.4, 0.2, -4.4], [6.2, 2.9, -0.8], 0.36, 0.32, DARK), plank(base, [5.2, 0.15, 1.2], [8.6, 0.35, 3.4], 0.32, 0.3, DARK);
    P.block(0, 0, -4.2, 3.0, 0.3, 2.0, LIGHT, { r: 0.05 }), P.block(0, 0.3, -4.2, 2.1, 0.78, 1.1, STONE, { r: 0.04 }), P.block(0, 1.08, -4.2, 2.5, 0.16, 1.4, LIGHT, { r: 0.04, bottom: true }), T.piece(0, -4.2, 0, (Q) => relic(Q, 2.05)), tufts(V, 70, 8.6, 5.6, 17);
  }, ({ stone }) => { const A = stone("ashlar"); for (const [x, z, l, h, r] of [[-6.2, -6, 6.6, 4.8, 0], [6.6, -6, 5.6, 3.8, 0], [-9.2, -2.4, 6.2, 4.2, Math.PI / 2], [9.2, 2.6, 2.8, 5.4, Math.PI / 2], [-6.4, 6, 5.4, 3.4, 0]]) A.block(x, -0.5, z, l, h + 0.5, 1.05, STONE, { ry: r, r: 0 }); stone("plain").block(0, 4.6, 6, 6.2, 2.4, 1.2, LIGHT, { r: 0, bottom: true }); for (const s of [-1, 1]) stone("plain").block(s * 2.4, -0.4, 6, 1.2, 5.2, 1.2, STONE, { r: 0 }); }];
  const PILLARS = [6.4, 2.1, 5.8, 6.4, 1.2, 3.4, 6.4, 6.4, 2.8, 0.8, 4.6, 6.4];
  B0.ruinRing = [(T) => {
    const { stone, base } = T, P = stone("plain"), V = base("leaf"), seg = low ? 30 : 60; for (const [q, y] of [[10.8, 0], [10.2, 0.2]]) { const p = cutL([[q - 0.8, y + 0.2], [q, y + 0.2, 0.03], [q, y ? y : -2]]); (p.r = q), P.lathe(0, 0, 0, p, { seg, color: LIGHT }); } base("goods").lathe(0, 0, 0, [[0, 0.24], [9.6, 0.24]], { seg: 30, color: "#4a4132" }), flags(P, 19, 19, 0.42, 9, 9.3);
    ringOf(12, (x, z, a, k) => { T.piece(x * 8.6, z * 8.6, a, (Q) => pillar(Q, 0, 0, PILLARS[k], 0.5, k + 3), 1, { y: 0.38 }); if (PILLARS[k] > 6) P.block(x * 8.6, 0.38 + PILLARS[k], z * 8.6, 1.35, 0.3, 1.35, LIGHT, { ry: a, r: 0.05, bottom: true }); });
    for (const k of [6, 2, 11]) { const a = ((k + 0.5) / 12) * TAU; if (PILLARS[k] > 5 && PILLARS[(k + 1) % 12] > 5) P.block(Math.sin(a) * 8.35, 7.05, Math.cos(a) * 8.35, 4.9, 0.72, 1.05, LIGHT, { ry: a, r: 0.05, bottom: true }), P.block(Math.sin(a) * 8.4, 7.77, Math.cos(a) * 8.4, 5.1, 0.26, 1.35, LIGHT, { ry: a, r: 0.04, bottom: true }); }
    const s = [[2.2, 1.9], [2.5, 1.6, 1], [3.1, 1.0, 1], [3.4, 0.4]]; (s.r = 3), stone("ashlar").lathe(0, 0, 0, s, { seg: low ? 16 : 28, color: STONE }), P.lathe(0, 0, 0, [[0, 1.86], [2.2, 1.9]], { seg: 20, color: LIGHT }); T.piece(0, 0, 0, (Q) => relic(Q, 4.0), 1.5, { y: -2.0 });
    for (let k = 0; k < 4; k++) drum(stone("marble"), 3.4 + k * 1.15, 5.0 - k * 0.55, 0.5, 1.0, 0.45, k); rubble(P, 22, 9.6, 9.6, 77), tufts(V, 90, 10, 10, 41), ringOf(9, (x, z, a, k) => ivy(V, x * 3.2, z * 3.2, 1.6, 1.5, a, 8, k + 60));
  }, ({ stone }) => { ringOf(12, (x, z, a, k) => stone("marble").lathe(x * 8.6, 0.2, z * 8.6, [[0, PILLARS[k]], [0.5, PILLARS[k]], [0.55, 0]], { seg: 6, color: MARBLE })), stone("plain").lathe(0, 0, 0, [[0, 0.4], [10.4, 0.4], [10.8, -1]], { seg: 20, color: LIGHT }), stone("plain").lathe(0, 0, 0, [[0, 1.9], [2.2, 1.9], [3.4, 0.4]], { seg: 10, color: STONE }); }];

  // --- the crossings: M its layers, base its own frame's corner; yAt(t) the deck's height t of the way over ---
  function crossing(M, c, mended, yAt, [OX, OY, OZ]) {
    const [ax, ay, bx, by] = c.seg, len = Math.hypot(bx - ax, by - ay), ry = Math.atan2(bx - ax, by - ay), w = c.half * 2, sn = Math.sin(ry), cs = Math.cos(ry);
    const P = (t, s, h = 0) => [ax + (bx - ax) * t + s * cs - OX, yAt(t) + h - OY, ay + (by - ay) * t - s * sn - OZ], r = rnd((ax * 3 + ay * 7) | 0), block = (n, t, s, h, W, H, D, color, o = {}) => { const [x, y, z] = P(t, s, h); M(n).block(x, y, z, W, H, D, color, { ry, r: 0.03, bottom: true, ...o }); };
    if (c.kind === "causeway" || c.kind === "ford") { // stepping stones; the ford: a fallen span of rock, rim to rim
      const n = Math.max(2, Math.round(len / 1.5)), ford = c.kind === "ford";
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, o = Math.sin(k * 2.1) * (ford ? 0.6 : 0.4), [x, y, z] = P(t, o), g = new THREE.CylinderGeometry(1, 0.9, 1, low ? 7 : 11, 2).toNonIndexed(); bumpy(g, k + 2, 0.07).scale(w * 0.5, ford ? 1.3 : 0.8, 0.82); M("plain").take(g, ford ? (k % 3 ? "#a87a5c" : "#c0926c") : k % 2 ? "#a9b0b0" : "#98a2a4", pose(x, y - (ford ? 0.63 : 0.38), z, ry + (r() - 0.5) * 0.3)), g.dispose(); if (ford) rock(M("plain"), P(t, o * 0.5)[0], y - 2.4, z, w * 0.38, 1.6, 0.9, "#8a6048", k + 1); else if (k % 4 === 1) { const [lx, ly, lz] = P(t, o + w * 0.42); M("iron").lathe(lx, ly - 0.3, lz, [[0.05, 0.75], [0.06, 0]], { seg: 7, color: GREEN }), M("lamp").lathe(lx, ly + 0.45, lz, [[0.0, 0.26], [0.11, 0.2], [0.08, 0]], { seg: 7 }); } }
      return;
    }
    const board = (t, dt, color, over = 1, tip = 0) => { const [x, y, z] = P(t, (r() - 0.5) * 0.05, -0.05), g = mesher(); g.block(0, -0.06, 0, w * over, 0.1, len * dt - 0.03, color, { r: 0.015, bottom: true }); const e = g.geo(), slope = Math.atan2(yAt(Math.min(1, t + 0.01)) - yAt(Math.max(0, t - 0.01)), len * (Math.min(1, t + 0.01) - Math.max(0, t - 0.01))); M("wood").take(e, null, pose(x, y, z, ry, 1, -slope, tip)), e.dispose(); };
    const planks = Math.max(3, Math.round(len / 0.34)), TIMBER = [OAK, "#8a6a4a", "#7a5a3e", "#94714e"];
    if (c.kind === "pier") {
      for (let k = 0; k < planks; k++) board((k + 0.5) / planks, 1 / planks, TIMBER[k % 4]); const n = Math.max(2, Math.round(len / 3));
      for (let i = 0; i <= n; i++) for (const s of [-1, 1]) { const [x, y, z] = P(Math.min(0.985, Math.max(0.015, i / n)), s * (w / 2 + 0.02)), g = i % 2 === 0 || i === n; post(M("wood"), x, y - 3.6, z, g ? 4.3 : 3.7, 0.13, DARK), g && M("goods").lathe(x, y + 0.42, z, [[0.15, 0.13], [0.155, 0]], { seg: 10, color: ROPE }); } for (const s of [-1, 1]) for (let i = 0; i + 2 <= n; i += 2) { const a = P(i / n, s * w / 2, 0.5), b = P((i + 2) / n, s * w / 2, 0.5); tube(M("goods"), [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.22, (a[2] + b[2]) / 2], b], 0.025, ROPE, 8, 5); }
      for (const s of [-1, 1]) plank(M, P(0, s * w * 0.36, -0.2), P(1, s * w * 0.36, -0.2), 0.2, 0.16, DARK); const [x, y, z] = P(0.985, w / 2); M("iron").lathe(x, y + 0.6, z, [[0.03, 1.1], [0.035, 0]], { seg: 7, color: GREEN }), M("lamp").lathe(x, y + 1.7, z, [[0.13, 0.26], [0.09, 0]], { seg: 7 }), M("iron").lathe(x, y + 1.96, z, [[0.01, 0.16], [0.17, 0]], { seg: 7, color: GREEN });
      return;
    }
    if (c.kind === "road") { // a stone bridge: its deck in flags, parapets, arches down to the water, a pier between them
      const n = Math.max(4, Math.round(len / 1.1)), spans = Math.max(1, Math.round(len / 13)), Q = M("ashlar"), F = M("plain");
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, m = Math.max(2, Math.round(w / 1.3)); for (let i = 0; i < m; i++) block("plain", t, -w / 2 + ((i + 0.5) * w) / m, -0.3, w / m - 0.03, 0.3 + (r() - 0.5) * 0.02, len / n - 0.03, [STONE, LIGHT, "#b9ab90"][Math.floor(r() * 3)]); for (const s of [-1, 1]) block("ashlar", t, s * (w / 2 + 0.22), -0.4, 0.44, 1.3, len / n + 0.02, STONE, { r: 0 }), block("plain", t, s * (w / 2 + 0.22), 0.9, 0.62, 0.16, len / n + 0.02, LIGHT, { r: 0.02 }); }
      const N = low ? 8 : 16; for (let q = 0; q < spans; q++) { const a = q / spans, b = (q + 1) / spans, half = (b - a) / 2, sr = (len * half - 0.7) / len, crown = -0.75, drop = Math.min(4.2, len * sr * 0.72); // (each arch: its ring's face, the wall over it, its soffit)
        const T = (i) => { const u = -1 + (2 * i) / N; return [(a + b) / 2 + sr * u, crown - drop * (1 - Math.sqrt(Math.max(0, 1 - u * u)))]; }, foot = (t) => yAt((a + b) / 2) - yAt(t);
        for (let i = 0; i < N; i++) { const [t0, h0] = T(i), [t1, h1] = T(i + 1); for (const s of [-1, 1]) { const o = s * (w / 2 + 0.4), A = P(t0, o, h0 + foot(t0)), C = P(t1, o, h1 + foot(t1)), D = P(t1, o, -0.35), E = P(t0, o, -0.35), nn = [s * cs, 0, -s * sn]; s > 0 ? Q.quad(A, C, D, E, nn, STONE) : Q.quad(C, A, E, D, nn, STONE); const lift = (p) => [p[0] + nn[0] * 0.08, p[1] + 0.42, p[2] + nn[2] * 0.08], out = (p) => [p[0] + nn[0] * 0.08, p[1], p[2] + nn[2] * 0.08]; F.quad(out(A), out(C), lift(C), lift(A), nn, i % 2 ? LIGHT : "#cfc2a6"); } const mid = (i + 0.5) / N; F.quad(P(t0, w / 2 + 0.4, h0 + foot(t0)), P(t0, -w / 2 - 0.4, h0 + foot(t0)), P(t1, -w / 2 - 0.4, h1 + foot(t1)), P(t1, w / 2 + 0.4, h1 + foot(t1)), [sn * (mid < 0.5 ? 1 : -1) * 0.6, -1, cs * (mid < 0.5 ? 1 : -1) * 0.6], DEEP); }
        for (const t of [a, b]) { const e = t === 0 || t === 1, h = 9; block("ashlar", Math.min(0.995, Math.max(0.005, t)), 0, -h - 0.35, w + 1.0, h, 1.45, STONE, { r: 0 }), !e && t === b && block("plain", t, 0, -h, w + 2.0, h - 2.6, 1.0, LIGHT, { r: 0.1 }); } }
      for (const t of [0.01, 0.99]) for (const s of [-1, 1]) { const [x, y, z] = P(t, s * (w / 2 + 0.24)); F.block(x, y - 0.4, z, 0.95, 1.85, 0.95, LIGHT, { ry, r: 0.04 }), F.block(x, y + 1.45, z, 1.15, 0.18, 1.15, LIGHT, { ry, r: 0.04, bottom: true }), finial(M, x, y + 1.6, z, 0.9); }
      return;
    }
    const sound = mended; // a timber span, or a rope one over the gorge: whole when it's mended, planks gone when it isn't
    for (let k = 0; k < planks; k++) { if (!sound && (k % 7 === 3 || k % 11 === 5)) continue; board((k + 0.5) / planks, 1 / planks, TIMBER[Math.floor(r() * 4)], sound ? 1 : 0.84 + r() * 0.16, sound ? 0 : (r() - 0.5) * 0.12); }
    for (const s of [-1, 1]) {
      const m = Math.max(3, Math.round(len / 2.2)), sag = c.kind === "gorge" ? 0.5 : 0.12, H = (t) => (sound ? 1.12 : 0.98) + sag * (Math.abs(2 * t - 1) ** 2 - 0.4), pts = []; for (let i = 0; i <= m; i++) pts.push(P(i / m, s * w / 2, H(i / m)));
      if (c.kind === "gorge") { tube(M("goods"), pts, 0.055, ROPE, m * 3, 6), tube(M("goods"), pts.map(([x, y, z], i) => [x, y - H(i / m) - 0.1, z]), 0.07, "#a8905f", m * 3, 6); for (let k = 1; k < m * 2; k++) if (sound || k % 5 !== 2) { const t = k / (m * 2); tube(M("goods"), [P(t, s * w / 2, -0.06), P(t, s * (w / 2 + 0.03), H(t) / 2), P(t, s * w / 2, H(t))], 0.022, ROPE, 3, 4); } for (const t of [0, 1]) { const [x, y, z] = P(t, s * (w / 2 + 0.3)); post(M("wood"), x, y - 1.0, z, 3.6, 0.2, DARK, 12); for (const h of [0.75, 1.15, 1.9]) M("goods").lathe(x, y + h, z, [[0.215, 0.14], [0.225, 0]], { seg: 12, color: ROPE }); M("gold").lathe(x, y + 2.6, z, [[0, 0.22], [0.12, 0.16, 1], [0.22, 0]], { seg: 12, color: GOLD }); } }
      else { for (let i = 0; i < m; i++) if (sound || i % 3 !== 1) plank(M, pts[i], pts[i + 1], 0.13, 0.1, OAK), plank(M, P(i / m, s * w / 2, 0.55), P((i + 1) / m, s * w / 2, 0.55), 0.09, 0.07, OAK); for (let i = 0; i <= m; i++) { const [x, y, z] = P(i / m, s * w / 2); post(M("wood"), x, y - 2.6, z, 2.6 + H(i / m) + 0.14, 0.1, DARK); } plank(M, P(0, s * w * 0.4, -0.24), P(1, s * w * 0.4, -0.24), 0.26, 0.2, DARK); }
    }
  }

  /** One crossing's meshes in group: { dispose }. */
  function span(group, c, mended, yAt) {
    const L = new Map(), o = [(c.seg[0] + c.seg[2]) / 2, yAt(0.5), (c.seg[1] + c.seg[3]) / 2], list = [];
    crossing((n) => L.get(n) ?? L.set(n, mesher()).get(n), c, mended, yAt, o);
    for (const [n, M] of L) { const m = new THREE.Mesh(M.geo(), mats.MAT[n]); m.position.set(...o), (m.castShadow = m.receiveShadow = n !== "lamp"), (m.name = `span-${c.kind}-${n}`), (m.matrixAutoUpdate = false), m.updateMatrix(), group.add(m), list.push(m); }
    return { dispose() { for (const m of list) group.remove(m), m.geometry.dispose(); } };
  }
  const made = new Map();
  /** A build with every tint as drawn: [[its material, geo]]. */
  const plain = (name) => made.get(name) ?? made.set(name, kit(B0[name][0]).map((p) => [mats.MAT[p.name] ?? p.name, p.geo])).get(name);
  const tools = { ...B, plank, rock, crag, crystal, post, rubble, broken, ivy, tufts, hoop, ringOf, banner, barrel, crate, pose, relic, drum, pillar }, PROPS = wildProps(tools, low), props = new Map(), life = lifeBuilds(tools, low);
  Object.assign(B0, life.builds);
  /** Something built once, on the ground it stands on: its meshes put in a group (own: the land's gem, glow, toon). fn({ base }) */
  const place = (group, own, fn) => { for (const p of kit(fn)) { const m = new THREE.Mesh(p.geo, mats.MAT[p.name] ?? own[p.name]); m.name = `wild-${p.name}`, (m.castShadow = m.receiveShadow = true), group.add(m); } };
  /** A scattered prop's parts: [[its material's name, geo]] (none: this kind isn't built here). */
  const prop = (k) => { if (!props.has(k)) props.set(k, PROPS[k] ? kit((T) => PROPS[k](T.base)).map((p) => [p.name, p.geo]) : []); return props.get(k); };
  return { kit, BUILDS: B0, plain, prop, tools, span, place, fence: life.fence, riftLip: life.riftLip, WHEELS, dispose() { for (const k of [...made.values(), ...props.values()]) for (const [, g] of k) g.dispose(); B.dispose(); } };
}
