// The Sendlands' builders: what the Citadel (citadel-town.js) and the villages (villages.js) are built with. Each part is
// made where it's easy (the middle of its foot at 0, its face to +z) and set where it belongs; finish() merges it all by
// material, repeats drawn as copies. Its stone is the Colosseum's (colosseum/mason.js cuts it, surfaces.js weathers it).
//
//   const mats = landMats({ low });   mats.night(n)                          one set for the whole land
//   const B = createBuilders({ root, base, at, sun, low, mats });            root stands at `base`
//   B.set(matrix, (M) => M("ashlar").block(…)), B.stamp(key, matrix, build)  … B.finish()
import * as THREE from "three";
import { arch, column, cut, entablature, mesher } from "../colosseum/mason.js";
import { picture, withMark } from "../colosseum/cloths.js";
import { fires, sailcloth, travertine } from "../colosseum/surfaces.js";
import { finish as finishOf } from "../royale/solids.js";
import { atOnce } from "../../engine/breath.js";
import { crystalMaterial } from "../palace.js";
import { NOISE, fairDice } from "../../engine/land.js";

export const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
export const STONE = "#ddd0b6", LIGHT = "#eee5d2", DEEP = "#b9a888", MARBLE = "#f3eee4", GOLD = "#e2bd5e", GREEN = "#2f5a41", SLATE = "#5f7f74", IRON = "#dfe8dc", OAK = "#8a6240", DARK = "#4d3524", PLASTER = "#efe4cc";
export const leaves = ["#6fa04a", "#5c9142", "#82ad55"];
export const rnd = (seed) => { let s = (seed * 2654435761) >>> 0 || 1; return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), s / 4294967296); };

/** Slates (or copper scales) in their courses, colored by their vertices, uv in meters (v up the slope). */
function slates({ low, thatch = false }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05, name: thatch ? "ct-thatch" : "ct-slate" });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vT;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvT = uv;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vT; float tH, tR;\n${fairDice(NOISE)}`)
      .replace("#include <color_fragment>", thatch ? `#include <color_fragment>
      {
        float px = max(length(dFdx(vT)), length(dFdy(vT))), k1 = 1.0 - smoothstep(0.05, 0.3, px), k2 = 1.0 - smoothstep(0.004, 0.025, px);
        float row = vT.y / 1.7 + 0.22 * n21(vec2(vT.x * 0.9, 3.0)) + 0.05 * n21(vec2(vT.x * 7.0, 5.0)), lip = fract(row), comb = vT.x + 0.05 * n21(vT * vec2(2.0, 0.7)), reed = n21(vec2(comb * 58.0, vT.y * 1.3)), bunch = 0.6 * n21(vec2(comb * 11.0, vT.y * 0.9 + 4.0)) + 0.4 * n21(vec2(comb * 4.1, vT.y * 0.5));
        vec3 c = diffuseColor.rgb * (0.66 + 0.4 * mix(0.5, bunch, k1) + 0.44 * mix(0.5, reed, k2)) * (1.0 - 0.34 * k1 * (1.0 - smoothstep(0.0, 0.07, lip)));
        c = mix(c, vec3(dot(c, vec3(0.34))) * vec3(0.94, 0.95, 0.9), 0.55 * smoothstep(0.3, 0.75, n21(vT * 0.45 + 9.0))); c = mix(c, vec3(0.2, 0.24, 0.09), 0.5 * smoothstep(0.62, 0.8, n21(vT * 0.6 + 3.0)));
        diffuseColor.rgb = c; tH = 0.03 * (1.0 - lip) * k1 + 0.007 * reed * k2 + 0.02 * bunch * k1; tR = 0.94;
      }` : `#include <color_fragment>
      {
        float px = max(length(dFdx(vT)), length(dFdy(vT))), k1 = 1.0 - smoothstep(0.05, 0.3, px), k2 = 1.0 - smoothstep(0.004, 0.03, px);
        vec2 s = vT / vec2(0.34, 0.27); float row = floor(s.y); s.x += 0.5 * mod(row, 2.0); vec2 id = vec2(floor(s.x), row), f = fract(s);
        float edge = min(f.x, 1.0 - f.x) * 0.34, lip = f.y, tone = h21(mod(id, 311.0) + 3.0);
        vec3 c = diffuseColor.rgb * mix(1.0, 0.74 + 0.52 * tone, k1); c = mix(c, c * vec3(1.16, 1.02, 0.84), step(0.86, h21(mod(id, 197.0) + 11.0)) * k1);
        c *= 1.0 - k1 * (0.5 * (1.0 - smoothstep(0.0, 0.16, lip)) + 0.45 * (1.0 - smoothstep(0.0, 0.012 + px, edge)));
        float moss = smoothstep(0.6, 0.8, n21(vT * 0.55 + 3.0)) * 0.55; c = mix(c, vec3(0.2, 0.25, 0.1), moss * (0.5 + 0.5 * n21(vT * 7.0)));
        c *= 0.88 + 0.24 * n21(vT * 2.3) + 0.1 * (n21(vT * 60.0) - 0.5) * k2;
        diffuseColor.rgb = c; tH = k1 * (0.018 * (1.0 - f.y) + 0.004 * tone - 0.01 * (1.0 - smoothstep(0.0, 0.02, edge))); tR = 0.5 + 0.3 * moss + 0.16 * tone;
      }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = tR;")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = bumped(normal, -vViewPosition, tH);");
  };
  m.customProgramCacheKey = () => `ctSlate2:${low}:${thatch}`;
  return m;
}

/** One leaf, drawn into a picture: its two halves lit apart, a rib down the middle. */
function leafInto(g, x, y, a, l, k) {
  g.save(), g.translate(x, y), g.rotate(a);
  for (const e of [-1, 1]) (g.fillStyle = `rgb(${k * (e > 0 ? 0.86 : 0.7)},${k * (e > 0 ? 1.05 : 0.88)},${k * (e > 0 ? 0.64 : 0.52)})`), g.beginPath(), g.moveTo(-l, 0), g.quadraticCurveTo(-l * 0.1, e * l * 0.86, l * 1.05, 0), g.lineTo(-l, 0), g.fill();
  (g.strokeStyle = `rgba(${k * 1.1},${k * 1.2},${k * 0.8},.55)`), (g.lineWidth = l * 0.07), g.beginPath(), g.moveTo(-l, 0), g.lineTo(l * 0.9, 0), g.stroke(), g.restore();
}
/** Sprays of leaves on a card. */
function leafCards() {
  const map = picture(256, 256, (g, done) => {
    const w = 256, r = rnd(7);
    g.clearRect(0, 0, w, w);
    for (let i = 0; i < 64; i++) { const a = i * 2.4, d = Math.sqrt(i / 64) * w * 0.4; leafInto(g, w / 2 + Math.cos(a) * d, w / 2 + Math.sin(a) * d, a + (r() - 0.5) * 2.4, 19 + r() * 7, 120 + r() * 95); }
    done();
  });
  return new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.82, name: "ct-leaf" });
}
/** A clipped hedge's face: leaf on leaf, dark between them (1.1 m to the picture). */
function hedgeFace() {
  const draw = (tall) => picture(512, 512, (g, done) => {
    const w = 512, r = rnd(23);
    (g.fillStyle = tall ? "#000" : "#1c2a14"), g.fillRect(0, 0, w, w);
    for (let i = 0; i < 950; i++) { const x = r() * w, y = r() * w, a = r() * TAU, l = 17 + r() * 8, up = i / 950, k = tall ? 40 + 200 * up : (70 + 130 * up) * (0.85 + r() * 0.3); for (const ox of [-w, 0, w]) for (const oy of [-w, 0, w]) if (x + ox > -30 && x + ox < w + 30 && y + oy > -30 && y + oy < w + 30) leafInto(g, x + ox, y + oy, a, l, k); }
    done();
  });
  const map = draw(false), bump = draw(true);
  for (const t of [map, bump]) (t.wrapS = t.wrapT = THREE.RepeatWrapping), t.repeat.set(0.9, 0.9), (t.anisotropy = 8);
  bump.colorSpace = THREE.NoColorSpace;
  return new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 3.2, vertexColors: true, roughness: 0.8, name: "ct-hedge" });
}

/** What it's all made of. */
export function landMats({ low = false } = {}) {
  const trash = [], keep = (o) => (trash.push(o), o);
  const cutM = (n, o) => keep(travertine(`ct-${n}`, { low, ...o })), F = (n, o) => keep(finishOf(n, { low, wear: 0.7, ...o }));
  const MAT = {
    ashlar: cutM("ashlar", { course: 0.5, block: 1.16 }), plain: cutM("plain", { rough: 0.84 }), marble: cutM("marble", { pits: 0.25, rough: 0.4, wear: 0.4 }), plaster: F("matte"), slate: keep(slates({ low })), thatch: keep(slates({ low, thatch: true })),
    gold: F("gold"), iron: F("painted"), metal: F("metal"), wood: F("wood"), leaf: keep(leafCards()), hedge: keep(hedgeFace()), goods: F("matte"),
    glass: keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.5, name: "ct-glass" })),
    crystal: keep(Object.assign(crystalMaterial(), { transparent: true, opacity: 0.85, name: "ct-crystal" })),
    pane: keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.35, envMapIntensity: 1.2, emissive: "#ffab52", emissiveIntensity: 0, name: "ct-pane" })),
    lamp: keep(new THREE.MeshStandardMaterial({ color: "#fff2d6", roughness: 0.35, emissive: "#ffb765", emissiveIntensity: 0.2, name: "ct-lamp" })),
    petal: keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, name: "ct-petal" })),
  };

  const night = (n) => { (MAT.pane.emissiveIntensity = 0.02 + 1.15 * n), (MAT.lamp.emissiveIntensity = 0.25 + 3.2 * n); };
  night(0);
  return { MAT, night, dispose() { for (const o of trash) o.dispose?.(); } };
}

export function createBuilders({ root, base, at, sun, low = false, mats, whole = false }) {
  const trash = [], keep = (o) => (trash.push(o), o), [BX, BY, BZ] = base, MAT = mats.MAT;
  const flames = [], marks = [], porchPosts = [], cloth = { pos: [], col: [], flap: [], idx: [] };
  const add = (m, { cast = true, receive = true } = {}) => { (m.castShadow = cast && !m.material.transparent), (m.receiveShadow = receive), (m.matrixAutoUpdate = false), m.updateMatrix(), root.add(m); return m; };

  // --- how it's put together: parts built where it's easy (the middle of the foot at 0, the face to +z), set where they belong ---
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), pose = (x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx) => m4.compose(new THREE.Vector3(x, y, z), q4.setFromAxisAngle(UP, yaw), new THREE.Vector3(sx, sy, sz)).clone();
  const put = (x, z, yaw = 0, y = 0) => pose(x - BX, at(x, z) - BY + y, z - BZ, yaw), shift = (m, x, y, z, yaw = 0, s = 1) => m.clone().multiply(pose(x, y, z, yaw, s));
  const bins = new Map(), sector = (m) => { if (whole) return "a"; const x = m.elements[12], z = m.elements[14]; return Math.hypot(x, z) < 30 ? "c" : Math.abs(x) > Math.abs(z) ? (x > 0 ? "e" : "w") : z > 0 ? "s" : "n"; };
  const wares = [];
  const set = (matrix, build) => {
    const L = new Map(), s = sector(matrix);
    build((n) => L.get(n) ?? L.set(n, mesher()).get(n));
    for (const [n, M] of L) {
      if (n === "goods" && M.faces > 700) { const g = M.geo(); wares.push([g.applyMatrix4(matrix), matrix.elements[12], matrix.elements[14]]); continue; }
      const k = `${n}|${s}`, g = M.geo(); (bins.get(k) ?? bins.set(k, mesher()).get(k)).take(g, null, matrix), g.dispose();
    }
  };
  const stamps = new Map();
  /** The same thing many times over: built once. o.reach: drawn within so many meters; past them o.far's plainer build, if any. */
  const stamp = (key, matrix, build, o = {}) => (stamps.get(key) ?? stamps.set(key, { build, o, list: [] }).get(key)).list.push(matrix);
  const cutL = (prof) => (low ? prof.map(([a, b, , c]) => [a, b, 0, c]) : cut(prof));
  /** A profile along a straight line that looks +z, w long, its face at z. */
  const along = (M, prof, w, z = 0, o) => M.sweep(prof, [-w / 2, w / 2].map((x) => ({ at: (e, y) => [x, y, z + e], n: [0, 1], u: x })), o);
  /** A profile round a w × d block. */
  const round = (M, prof, w, d, o) => {
    const C = [[-1, 1], [1, 1], [1, -1], [-1, -1]], N = [[0, 1], [1, 0], [0, -1], [-1, 0]], stops = [];
    let u = 0;
    for (let i = 0; i < 4; i++) for (const c of [C[i], C[(i + 1) % 4]]) { stops.push({ at: (e, y) => [c[0] * (w / 2 + e), y, c[1] * (d / 2 + e)], n: N[i], u }); if (c === C[i]) u += i % 2 ? d : w; }
    M.sweep(prof, stops, { flat: true, ...o });
  };
  /** A sheet of slates (or anything): its corners round, looking the way n does; u along the first edge, v up it. */
  const face = (M, P, color) => {
    const a = new THREE.Vector3(...P[0]), b = new THREE.Vector3(...P[1]), c = new THREE.Vector3(...P[2]), u = b.clone().sub(a).normalize(), n = u.clone().cross(c.clone().sub(a)).normalize(), v = n.clone().cross(u);
    const id = P.map((p) => { const d = new THREE.Vector3(...p).sub(a); return M.vert(p, n.toArray(), [d.dot(u), d.dot(v)], [0, 9, 9], color); });
    for (let i = 1; i < P.length - 1; i++) M.tri(id[0], id[i], id[i + 1], n.toArray());
  };
  /** A roof's sheet with some thickness: P its corners (the eave first), its underside and edges boarded. */
  const slab = (M, mat, P, th, color, under) => {
    const [a, b, c] = P.map((p) => new THREE.Vector3(...p)), n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), lo = P.map((p) => [p[0] - n.x * th, p[1] - n.y * th, p[2] - n.z * th]), edge = mat === "thatch" ? M(mat) : M("wood"), W = M("wood");
    face(M(mat), P, color), W.quad(lo[3], lo[2], lo[1], lo[0], n.clone().negate().toArray(), under);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, e = new THREE.Vector3(...P[j]).sub(new THREE.Vector3(...P[i])).cross(n).normalize(); edge.quad(lo[i], lo[j], P[j], P[i], e.toArray(), mat === "thatch" ? color : under); }
  };
  /** A board from a to b, w wide and t thick. */
  const plank = (M, a, b, w, t, color) => {
    const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), l = D.length(), x = D.clone().divideScalar(l), z = Math.abs(x.y) > 0.98 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(x.x, 0, x.z).normalize().cross(UP).negate(), y = z.clone().cross(x).normalize(); z.copy(x).cross(y);
    const g = mesher(); g.block(0, -w / 2, 0, l, w, t, color, { r: Math.min(w, t) * 0.18, bottom: true }); const q = g.geo(); M.take(q, null, new THREE.Matrix4().makeBasis(x, y, z).setPosition(A.addScaledVector(D, 0.5))), q.dispose();
  };
  const tube = (M, pts, r, color, n = pts.length * 2, seg = low ? 4 : 6) => { const t = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, seg); M.take(t, color), t.dispose(); };
  const ball = (M, x, y, z, r, color, n = 12) => M.take(new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7)), color, new THREE.Matrix4().makeTranslation(x, y, z));
  /** A cut crystal on its gilt cup. */
  const jewel = (M, x, y, z, r, color = "#d8f7e6") => { M("gold").lathe(x, y, z, [[r * 0.5, r * 0.34], [r * 0.7, r * 0.26, 1], [r * 0.4, r * 0.06, 1], [r * 0.52, 0]], { seg: 14, color: GOLD }), M("crystal").take(new THREE.OctahedronGeometry(r, 0).scale(0.72, 1.35, 0.72), color, new THREE.Matrix4().makeTranslation(x, y + r * 1.55, z)); };
  const CAP = [[0, 0.34], [0.05, 0.33, 1], [0.12, 0.25, 1], [0.05, 0.16, 1], [0.16, 0.1, 1], [0.2, 0.04, 1], [0.13, 0]];
  const finial = (M, x, y, z, s) => M("gold").lathe(x, y, z, CAP.map(([r, h, f]) => [r * s * 1.6, h * s * 4, f]), { seg: 14, color: GOLD });

  /** A sheet of cloth: at(u, v) → point, its colors, how far it swings. */
  function sheet(matrix, nu, nv, point, color, flap) {
    const b = cloth.pos.length / 3, v3 = new THREE.Vector3(), c = new THREE.Color();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      v3.set(...point(i / nu, j / nv)).applyMatrix4(matrix), cloth.pos.push(v3.x, v3.y, v3.z), c.set(color(i, j)), cloth.col.push(c.r, c.g, c.b);
      v3.set(...flap(i / nu, j / nv)).transformDirection(matrix).multiplyScalar(Math.hypot(...flap(i / nu, j / nv))), cloth.flap.push(v3.x || 0, v3.y || 0, v3.z || 0);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = b + j * (nu + 1) + i; cloth.idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
  }
  /** An awning over w × d, its back edge at y1, its front at y0, a scalloped hem before it, striped. */
  function awning(matrix, w, d, y0, y1, colors, { z = 0, n = 12 } = {}) {
    for (let k = 0; k < n; k++) { // (a stripe a sheet: its colors end where it does)
      const s = low ? 1 : 3, u0 = -w / 2 + (k / n) * w, dw = w / n, col = colors[k % colors.length];
      sheet(matrix, s, low ? 2 : 5, (u, v) => [u0 + u * dw, y1 + (y0 - y1) * v - 0.16 * Math.sin(v * Math.PI) - 0.03 * Math.sin(u * Math.PI), z - d / 2 + d * v], () => col, (u, v) => [0, 0.05 * Math.sin(v * Math.PI), 0]);
      sheet(matrix, low ? 2 : 6, 2, (u, v) => [u0 + u * dw, y0 - v * (0.16 + 0.26 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2))), z + d / 2 + 0.02], (i, j) => (j === 2 ? GOLD : col), (u, v) => [0, 0, 0.05 * v]);
    }
  }

  // --- windows, columns, braziers, flowers: stamped wherever they're asked for ---
  const windowOf = (w, h, round2) => (M) => {
    const P = M("plain"), G = M("pane"), r = w / 2, sp = round2 ? h - r : h;
    if (round2) arch(P, r, sp, { ring: 0.2, deep: 0.02, n: 7, out: 0.09, color: LIGHT, inner: DEEP, low });
    else P.block(0, h, 0.02, w + 0.44, 0.24, 0.22, LIGHT, { r: 0.02, bottom: true }), P.block(0, h + 0.24, 0.04, w + 0.6, 0.09, 0.34, LIGHT, { r: 0.015, bottom: true });
    for (const s of [-1, 1]) P.block(s * (r + 0.09), 0, 0.02, 0.18, sp, 0.14, LIGHT, { r: 0.012 });
    P.block(0, -0.16, 0.06, w + 0.56, 0.16, 0.32, LIGHT, { r: 0.02, bottom: true });
    const s = new THREE.Shape();
    s.moveTo(-r, 0), s.lineTo(r, 0), s.lineTo(r, sp), round2 ? s.absarc(0, sp, r, 0, Math.PI) : s.lineTo(-r, sp), s.lineTo(-r, 0);
    G.plate(s, 0.035, "#33454c", { curve: 8 });
    const B = M("wood"), y1 = round2 ? h - 0.05 : h;
    for (const x of w > 1.1 ? [-w / 6, w / 6] : [0]) B.block(x, 0, 0.055, 0.045, y1 - (round2 ? Math.abs(x) * 0.25 : 0), 0.05, IRON, { r: 0.005 });
    for (let y = 0.02; y < sp + 0.1; y += sp / Math.max(2, Math.round(sp / 0.62))) B.block(0, y, 0.055, w, 0.045, 0.05, IRON, { r: 0.005 });
  };
  const plainWindow = (w, h, round2) => (M) => {
    const P = M("plain"), r = w / 2, sp = round2 ? h - r : h, s = new THREE.Shape(), a = new THREE.Shape();
    for (const [S, q] of [[s, r], [a, r + 0.2]]) S.moveTo(-q, 0), S.lineTo(q, 0), S.lineTo(q, sp), round2 ? S.absarc(0, sp, q, 0, Math.PI) : (S.lineTo(q, sp + 0.24), S.lineTo(-q, sp + 0.24)), S.lineTo(-q, 0);
    P.plate(a, 0.045, LIGHT, { curve: 4 }), M("pane").plate(s, 0.06, "#33454c", { curve: 4 }), P.quad([-r - 0.28, 0, 0.2], [r + 0.28, 0, 0.2], [r + 0.28, 0, 0], [-r - 0.28, 0, 0], [0, 1, 0], LIGHT), P.quad([-r - 0.28, -0.16, 0.2], [r + 0.28, -0.16, 0.2], [r + 0.28, 0, 0.2], [-r - 0.28, 0, 0.2], [0, 0, 1], LIGHT);
  };
  const win = (m, x, y, z, yaw = 0, w = 1.2, h = 2.3, round2 = true) => stamp(`win${w}|${h}|${round2}`, shift(m, x, y, z, yaw), windowOf(w, h, round2), { cast: false, reach: 85, far: plainWindow(w, h, round2) });
  const col = (m, order, x, y, z, h, r, color = LIGHT) => stamp(`col${order}|${h}|${r}|${color}`, shift(m, x, y, z), (M) => column(M("marble"), order, h, r, { half: false, low, color }), { reach: 75, far: (M) => column(M("marble"), order, h, r, { half: false, low: true, color }) });
  /** A gilt bowl on a stone post, burning. */
  const brazier = (m, x, y, z, s = 1) => {
    stamp("brazier", shift(m, x, y, z, 0, s), (M) => {
      M("plain").lathe(0, 0, 0, [[0.3, 1.02], [0.34, 0.96, 1], [0.24, 0.88, 1], [0.2, 0.8], [0.19, 0.3, 1], [0.26, 0.22, 1], [0.36, 0.14], [0.4, 0.12, 1], [0.4, 0]], { seg: 18, color: LIGHT });
      M("gold").lathe(0, 1.0, 0, [[0.4, 0.33], [0.56, 0.4], [0.6, 0.37, 1], [0.5, 0.2, 1], [0.24, 0.05, 1], [0.16, 0]], { seg: 22, color: "#c99a45" });
      M("goods").lathe(0, 1.3, 0, [[0, 0.06], [0.42, 0]], { seg: 12, color: "#1d1512" });
    });
    const p = new THREE.Vector3(x, y + 1.3 * s, z).applyMatrix4(m);
    flames.push([p.x, p.y, p.z, 0.95 * s]);
  };
  const PETALS = ["#ff7fb8", "#ffd34d", "#ffffff", "#ff8a4a", "#7f9bff", "#e2453f"];
  /** A clump of flowers. */
  const flowers = (m, x, y, z, s, k, yaw) => stamp(`flower${k % PETALS.length}`, shift(m, x, y, z, yaw, s), (M) => {
    const P = M("petal"), r = rnd(k % PETALS.length + 3), tint = new THREE.Color(), leaf = "#4f8a38";
    for (let i = 0; i < (low ? 4 : 7); i++) {
      const a = i * 2.4, d = 0.05 + 0.13 * Math.sqrt(i), h = 0.3 + r() * 0.24, cx = Math.cos(a) * d, cz = Math.sin(a) * d, lean = 0.5 + r() * 0.4, up = [Math.cos(a) * lean * 0.6, 1, Math.sin(a) * lean * 0.6];
      P.quad([cx * 0.5 - 0.008, 0, cz * 0.5], [cx * 0.5 + 0.008, 0, cz * 0.5], [cx + 0.008, h, cz], [cx - 0.008, h, cz], [0, 0.4, 1], leaf);
      for (let j = 0; j < 2; j++) { const b = a + j * 2.6 + 1, l = 0.16 + r() * 0.1; P.quad([cx * 0.5, 0.02, cz * 0.5], [cx * 0.5 + Math.cos(b) * l * 0.5 - Math.sin(b) * 0.03, 0.12, cz * 0.5 + Math.sin(b) * l * 0.5 + Math.cos(b) * 0.03], [cx * 0.5 + Math.cos(b) * l, 0.14, cz * 0.5 + Math.sin(b) * l], [cx * 0.5 + Math.cos(b) * l * 0.5 + Math.sin(b) * 0.03, 0.12, cz * 0.5 + Math.sin(b) * l * 0.5 - Math.cos(b) * 0.03], [0, 1, 0], leaf, { k: [0.7, 1, 1.1, 1] }); }
      const n = 6, R = 0.075 + r() * 0.03, C = `#${tint.set(PETALS[k % PETALS.length]).multiplyScalar(0.86 + r() * 0.2).getHexString()}`;
      for (let j = 0; j < n; j++) {
        const b = (j / n) * TAU + r(), p = (e, f, g) => [cx + Math.cos(b + f) * e, h + g + e * 0.25, cz + Math.sin(b + f) * e];
        P.quad(p(0.012, 0, 0), p(R * 0.62, -0.42, 0.006), p(R, 0, 0.0), p(R * 0.62, 0.42, 0.006), up, C, { k: [0.7, 0.95, 1.08, 0.95] });
      }
      P.take(new THREE.SphereGeometry(0.018, 6, 4), "#f2c12e", new THREE.Matrix4().makeTranslation(cx, h + 0.012, cz));
    }
  }, { cast: false, reach: 70 });
  /** A spray of leaves standing on a surface. */
  const spray = (M, x, y, z, n, s, color, k = 1) => {
    const N = new THREE.Vector3(...n).normalize(), u = new THREE.Vector3(0, 1, 0).cross(N); if (u.lengthSq() < 0.01) u.set(1, 0, 0); u.normalize();
    const v = N.clone().cross(u), a = x * 7.1 + z * 3.3 + y * 5.7, c = Math.cos(a) * s / 2, d = Math.sin(a) * s / 2, p = (i, j) => [x + u.x * i + v.x * j, y + u.y * i + v.y * j, z + u.z * i + v.z * j];
    const id = [p(-c + d, -d - c), p(c + d, d - c), p(c - d, d + c), p(-c - d, -d + c)].map((q, i) => M.vert(q, N.toArray(), [[0, 0], [1, 0], [1, 1], [0, 1]][i], [0, 9, 9], color, k));
    M.tri(id[0], id[1], id[2], N.toArray()), M.tri(id[0], id[2], id[3], N.toArray());
  };

  const GOODS = ["#c8643a", "#e0b23c", "#7c9a4a", "#a8452f", "#5b7f9a", "#e6dcc4", "#8a5a9a"];
  function goods(M, w, y, z, d, seed) { // a shelf's worth, side by side
    const r = rnd(seed), Q = M("goods");
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.15;) {
      const k = Math.floor(r() * 5), c = GOODS[Math.floor(r() * GOODS.length)], s = 0.14 + r() * 0.08;
      if (k === 0) Q.lathe(x + s, y, z, [[s * 0.42, s * 2.6], [s * 0.5, s * 2.5, 1], [s * 0.36, s * 2.2, 1], [s * 0.9, s * 1.5, 1], [s * 0.8, s * 0.3, 1], [s * 0.6, 0]], { seg: 10, color: c }), (x += s * 2.3);
      else if (k === 1) { for (let i = 0; i < 4; i++) Q.block(x + 0.05 + i * 0.075, y, z, 0.066, 0.3 + r() * 0.12, 0.24, GOODS[Math.floor(r() * GOODS.length)], { r: 0.008 }); x += 0.42; }
      else if (k === 2) { M("wood").block(x + 0.26, y, z, 0.5, 0.2, d * 0.8, OAK, { r: 0.012 }); for (let i = 0; i < (low ? 5 : 11); i++) ball(Q, x + 0.1 + (i % 4) * 0.105, y + 0.2 + (i > 7 ? 0.08 : 0), z - d * 0.25 + Math.floor((i % 8) / 4) * d * 0.4 + (i > 7 ? 0.1 : 0), 0.065, c, 7); x += 0.62; }
      else if (k === 3) { for (let i = 0; i < 3; i++) Q.take(new THREE.CylinderGeometry(0.075, 0.075, d * 0.85, 9).rotateX(Math.PI / 2), i % 2 ? "#ece0c2" : c, new THREE.Matrix4().makeTranslation(x + 0.1 + (i % 2) * 0.16 + (i === 2 ? 0.08 : 0), y + 0.075 + (i === 2 ? 0.13 : 0), z)); x += 0.44; }
      else Q.lathe(x + s, y, z, [[0, s * 1.7], [s * 0.3, s * 1.66, 1], [s * 0.3, s * 1.45], [s, s * 1.3, 1], [s, s * 0.1, 1], [s * 0.9, 0]], { seg: 12, color: c }), (x += s * 2.4);
      x += 0.08 + r() * 0.1;
    }
  }
  const boothOf = ({ w, d, h, seed, guild }) => (M) => {
    const W = M("wood"), P = M("plain"), z1 = d / 2 - 0.75;
    P.block(0, -0.4, 0, w + 0.5, 0.48, d + 0.4, STONE, { r: 0.04 });
    // the counter: panels in their frames, a stone top worn round at the edge
    W.block(0, 0.08, z1, w - 0.1, 0.98, 0.95, OAK, { r: 0.015 }), P.block(0, 1.06, z1, w + 0.12, 0.11, 1.2, LIGHT, { r: 0.03, bottom: true });
    const np = Math.round(w / 1.25);
    for (let i = 0; i < np; i++) { const x = -w / 2 + ((i + 0.5) * w) / np; W.block(x, 0.24, z1 + 0.48, w / np - 0.32, 0.66, 0.05, DARK, { r: 0.02 }), W.block(x, 0.32, z1 + 0.5, w / np - 0.5, 0.5, 0.06, OAK, { r: 0.025 }); }
    // the back wall: wainscot, plaster, three shelves
    W.block(0, 0.08, -d / 2 + 0.3, w - 0.1, 1.3, 0.24, DARK, { r: 0.02 }), M("plaster").block(0, 1.38, -d / 2 + 0.3, w - 0.2, h - 2.0, 0.18, PLASTER, { r: 0.01 });
    for (let s = 0; s < 3; s++) { const y = 1.6 + s * 0.95; if (y + 0.6 > h - 0.6) break; W.block(0, y, -d / 2 + 0.62, w - 0.5, 0.06, 0.46, OAK, { r: 0.01, bottom: true }), goods(M, w - 0.7, y + 0.06, -d / 2 + 0.62, 0.42, seed * 11 + s); for (const x of [-w / 3, 0, w / 3]) W.block(x, y - 0.24, -d / 2 + 0.5, 0.06, 0.24, 0.3, DARK, { r: 0.01, bottom: true }); }
    goods(M, w * 0.8, 1.17, z1 - 0.1, 0.5, seed * 11 + 7);
    const nx = w > 11 ? 4 : 3; // its posts
    for (let i = 0; i < nx; i++) for (const z of [-d / 2 + 0.3, d / 2 - 0.2]) { const x = -w / 2 + 0.2 + (i * (w - 0.4)) / (nx - 1); if (z > 0 && i > 0 && i < nx - 1 && !guild) continue; P.block(x, 0.05, z, 0.42, 0.34, 0.42, LIGHT, { r: 0.03 }), W.lathe(x, 0.39, z, [[0.11, h - 0.95], [0.12, 2.3, 1], [0.17, 2.2, 1], [0.17, 2.05, 1], [0.12, 1.95, 1], [0.155, 1.0, 1], [0.12, 0.3, 1], [0.18, 0.2, 1], [0.18, 0]], { seg: 12, color: DARK }); for (const s of i ? (i === nx - 1 ? [-1] : [-1, 1]) : [1]) tube(W, [[x, h - 1.5, z], [x + s * 0.3, h - 1.0, z], [x + s * 0.8, h - 0.72, z]], 0.06, DARK, 6, 5); }
    for (const z of [-d / 2 + 0.3, d / 2 - 0.2]) W.block(0, h - 0.68, z, w + 0.3, 0.24, 0.24, DARK, { r: 0.02, bottom: true });
    for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) W.block(x, h - 0.5, 0, 0.2, 0.2, d, DARK, { r: 0.02, bottom: true });
    for (const s of [-1, 1]) { M("iron").lathe(s * (w / 2 - 1.0), h - 1.75, d / 2 - 0.1, [[0.015, 1.0], [0.015, 0.5, 0], [0.16, 0.38, 1], [0.17, 0.34]], { seg: 6, color: GREEN }), M("lamp").lathe(s * (w / 2 - 1.0), h - 1.75, d / 2 - 0.1, [[0.14, 0.35], [0.1, 0]], { seg: 6 }); }
  };

  /** Four walls with their base, quoins and cornice; h to the cornice's top. */
  const shell = (M, w, d, h, { color = STONE, y = 0, base = true, wall = "ashlar", corn = 0.95, quoins = true } = {}) => {
    round(M(wall), [[0, y + h - corn], [0, y + (base ? 1.05 : 0)]], w, d, { color, foot: y, head: y + h });
    if (base) round(M("ashlar"), cutL([[0.16, y + 0.86], [0.24, y - 1.2]]), w, d, { color: DEEP, foot: y }), round(M("plain"), cutL([[0, y + 1.05], [0.2, y + 1.02, 0.015], [0.2, y + 0.88, 0.015], [0.16, y + 0.86]]), w, d, { color: LIGHT });
    if (corn) round(M("plain"), entablature(y + h, corn, corn * 0.72), w, d, { color: LIGHT });
    if (quoins && !low) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let k = 0, q = y + (base ? 1.08 : 0.03); q < y + h - corn - 0.4; q += 0.5, k++) M("plain").block(i * (w / 2 - (k % 2 ? 0.24 : 0.36)), q, j * (d / 2 - (k % 2 ? 0.36 : 0.24)), k % 2 ? 0.56 : 0.8, 0.48, k % 2 ? 0.8 : 0.56, LIGHT, { r: 0.025 });
  };
  /** A porch: columns, what they carry, the gable over them. */
  const porch = (M, m, { w, z, h, n, order, r, gable = 0.22, dep = 1.8 }) => {
    const P = M("plain"), step = (w - 1.4) / (n - 1), eh = h * 0.15;
    for (const [k, y] of [[0.9, 0], [0.45, 0.16], [0, 0.32]]) P.block(0, y - (y ? 0 : 0.5), z - dep / 2 + 0.2, w + k * 2, 0.16 + (y ? 0 : 0.5), dep + 1.0 + k * 2, LIGHT, { r: 0.025 });
    for (let i = 0; i < n; i++) col(m, order, -w / 2 + 0.7 + i * step, 0.48, z, h - 0.48, r, MARBLE), (i - (n - 1) / 2) && porchPosts.push(shift(m, -w / 2 + 0.7 + i * step, 0, z));
    const c = mesher(); round(c, entablature(h + eh, eh, eh * 0.7), w, dep + 0.9, { color: LIGHT }); const g = c.geo(); P.take(g, null, new THREE.Matrix4().makeTranslation(0, 0, z - dep / 2 + 0.25)), g.dispose();
    if (gable) { // the gable: its field set back, the cornice up both rakes, slates behind
      const y = h + eh, rise = w * gable, z1 = z + 0.7, s = new THREE.Shape(), a = Math.atan2(rise, w / 2), l = Math.hypot(rise, w / 2); s.moveTo(-w / 2, y), s.lineTo(w / 2, y), s.lineTo(0, y + rise), P.plate(s, z1 - 0.25, STONE);
      for (const e of [-1, 1]) { const b = mesher(); b.block(0, 0, 0, l + 0.5, eh * 0.42, 0.62, LIGHT, { r: 0.03, bottom: true }); const q = b.geo(); P.take(q, null, new THREE.Matrix4().makeRotationZ(-e * a).setPosition((e * w) / 4 + e * 0.12, y + rise / 2 - 0.06, z1 - 0.06)), q.dispose(); }
      const S = M("slate"), zb = z - dep - 1.2; face(S, [[-w / 2 - 0.3, y + 0.12, zb], [-w / 2 - 0.3, y + 0.12, z1], [0, y + rise + 0.32, z1], [0, y + rise + 0.32, zb]].map((p) => p), SLATE), face(S, [[w / 2 + 0.3, y + 0.12, z1], [w / 2 + 0.3, y + 0.12, zb], [0, y + rise + 0.32, zb], [0, y + rise + 0.32, z1]], SLATE);
      M("gold").take(new THREE.TorusGeometry(rise * 0.27, 0.07, 8, 32), GOLD, new THREE.Matrix4().makeTranslation(0, y + rise * 0.38, z1 - 0.2)), marks.push([shift(m, 0, y + rise * 0.38, z1 - 0.2), rise * 0.46]), jewel(M, 0, y + rise + 0.3, z1 - 0.15, 0.3);
    }
  };
  /** A hipped roof over w × d, its eave at y. */
  const hip = (M, w, d, y, rise, { color = SLATE, over = 0.5, ridge = 0.35, mat = "slate", rib = null } = {}) => {
    const S = M(mat), a = w / 2 + over, b = d / 2 + over, k = Math.min(a, b) * (1 - ridge), rx = Math.max(0.01, a - k), rz = Math.max(0.01, b - k), t = y + rise;
    face(S, [[-a, y, b], [a, y, b], [rx, t, rz], [-rx, t, rz]], color), face(S, [[a, y, -b], [-a, y, -b], [-rx, t, -rz], [rx, t, -rz]], color), face(S, [[a, y, b], [a, y, -b], [rx, t, -rz], [rx, t, rz]], color), face(S, [[-a, y, -b], [-a, y, b], [-rx, t, rz], [-rx, t, -rz]], color);
    M("wood").quad([-a, y - 0.02, -b], [a, y - 0.02, -b], [a, y - 0.02, b], [-a, y - 0.02, b], [0, -1, 0], DARK), round(M("wood"), [[over, y + 0.05], [over, y - 0.16]], w, d, { color: rib ?? DARK });
    M("plain").block(0, t - 0.04, 0, rx * 2 + 0.16, 0.16, rz * 2 + 0.16, LIGHT, { r: 0.03 });
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) tube(M(rib ? "wood" : "gold"), [[i * a, y + 0.03, j * b], [i * (a + rx) / 2, y + rise / 2 + 0.04, j * (b + rz) / 2], [i * rx, t + 0.05, j * rz]], rib ? 0.09 : 0.06, rib ?? "#a9b49a", 6, 5);
    return [rx, t + 0.12, rz];
  };
  /** A dome on its drum; glazed: iron ribs and glass, else slates (or gilt) and gilt ribs. */
  const dome = (M, r, y, { k = 1, glazed = false, color = SLATE, drum = 0, n = 12, mat = "slate" } = {}) => {
    const P = M("plain"), seg = low ? 24 : 48;
    if (drum) { const p = [[r, y + drum - 0.4], [r, y]], c = entablature(y + drum, 0.7, 0.45).map(([o, q, f]) => [r + o, q, f]); (p.r = r), (c.r = r), M("ashlar").lathe(0, 0, 0, p, { seg, color: STONE }), P.lathe(0, 0, 0, c, { seg, color: LIGHT }); }
    const y1 = y + drum, prof = []; for (let i = 0; i <= 10; i++) { const a = (i / 10) * (Math.PI / 2); prof.push([Math.max(0.05, Math.sin(a) * r), y1 + Math.cos(a) * r * k, i && i < 10 ? 1 : 0]); } prof.r = r;
    M(glazed ? "glass" : mat).lathe(0, 0, 0, prof, { seg, color: glazed ? "#d6f2e6" : color });
    const R = M(glazed ? "iron" : "gold"); for (let i = 0; i < n; i++) { const a = (i / n) * TAU; tube(R, prof.filter((_, j) => j % 2 === 0).map(([x, q]) => [Math.sin(a) * (x + 0.02), q + 0.02, Math.cos(a) * (x + 0.02)]), glazed ? 0.06 : 0.07, glazed ? IRON : GOLD, 16, 5); }
    if (glazed) for (const j of [3, 5, 7, 9]) R.take(new THREE.TorusGeometry(prof[j][0] + 0.02, 0.045, 5, seg).rotateX(Math.PI / 2), IRON, new THREE.Matrix4().makeTranslation(0, prof[j][1], 0));
    const top = y1 + r * k; M("gold").lathe(0, top - 0.1, 0, [[0.18, 0.95], [0.4, 0.8, 1], [0.5, 0.55, 1], [0.34, 0.25, 1], [0.7, 0.1, 1], [0.8, 0]], { seg: 20, color: GOLD }), jewel(M, 0, top + 0.8, 0, 0.5);
  };
  /** Double doors under their arch. */
  const doors = (M, w, h, z, color = GREEN) => {
    const r = w / 2, P = mesher(); arch(P, r, h - r, { ring: 0.42, deep: 0.5, n: 13, out: 0.14, color: LIGHT, inner: DEEP, low }); const g = P.geo(); M("plain").take(g, null, new THREE.Matrix4().makeTranslation(0, 0.48, z)), g.dispose();
    const s = new THREE.Shape(); s.moveTo(-r, 0), s.lineTo(r, 0), s.lineTo(r, h - r), s.absarc(0, h - r, r, 0, Math.PI), s.lineTo(-r, 0); const W = M("wood"), G = M("gold"); W.plate(s, z + 0.03, color, { y0: 0.48 });
    for (const e of [-1, 1]) { for (const [y, q] of [[0.3, 0.9], [1.4, h - r - 1.5]]) W.block(e * r * 0.5, 0.48 + y, z + 0.04, r * 0.7, q, 0.05, color, { r: 0.02 }); W.block(e * 0.03, 0.48, z + 0.03, 0.05, h - 0.1, 0.06, DARK, { r: 0.01 }), ball(G, e * 0.18, 0.48 + 1.25, z + 0.13, 0.07, GOLD, 10); for (const y of [0.25, 1.3, h - r - 0.1]) G.block(e * (r - 0.45), 0.48 + y, z + 0.05, 0.75, 0.09, 0.05, "#a98a4a", { r: 0.01 }); }
  };
  /** A story of oak and plaster: sills, studs, a brace either side of every other bay. bays(i, x, dep, yaw): a window there? */
  const frame = (M, w, d, y1, y2, { color = PLASTER, beam = DARK, mat = "plaster", bays = null } = {}) => {
    const W = M("wood"); round(M(mat), [[0, y2], [0, y1]], w, d, { color });
    for (const [L, dep, yaw] of [[w, d, 0], [w, d, Math.PI], [d, w, Math.PI / 2], [d, w, -Math.PI / 2]]) {
      const turn = new THREE.Matrix4().makeRotationY(yaw), at2 = (x, y) => new THREE.Vector3(x, y, dep / 2 + 0.01).applyMatrix4(turn).toArray(), n = Math.max(2, Math.round(L / 2.95));
      for (const y of [y1 + 0.12, y2 - 0.12]) plank(W, at2(-L / 2 - 0.07, y), at2(L / 2 + 0.07, y), 0.24, 0.14, beam);
      for (let i = 0; i <= n; i++) plank(W, at2(-L / 2 + (i * L) / n, y1), at2(-L / 2 + (i * L) / n, y2), 0.22, 0.14, beam);
      for (let i = 0; i < n; i++) { const x = -L / 2 + ((i + 0.5) * L) / n; if (!bays?.(i, x, dep, yaw)) for (const e of [-1, 1]) plank(W, at2(x + e * (L / n / 2 - 0.12), y1 + 0.24), at2(x + e * (L / n / 2 - 0.62), y2 - 0.24), 0.15, 0.12, beam); }
    }
  };
  /** A lantern on its bracket, on a wall that faces +z. */
  const sconce = (m) => stamp("sconce", m, (M) => { const I = M("iron"); tube(I, [[0, 0.1, 0], [0, 0.35, 0.3], [0, 0.35, 0.7]], 0.035, GREEN), I.lathe(0, -0.35, 0.7, [[0.02, 0.66], [0.24, 0.46, 1], [0.25, 0.42]], { seg: 6, color: GREEN }), M("lamp").lathe(0, -0.35, 0.7, [[0.2, 0.43], [0.15, 0]], { seg: 6 }); }, { cast: false });
  /** A balustrade round a flat roof. */
  function balustrade(M, w, d, y) {
    const P = M("plain"); round(P, cutL([[-0.3, y + 1.02], [0.02, y + 1.02, 0.02], [0.02, y + 0.86, 0.02], [-0.04, y + 0.84]]), w, d, { color: LIGHT }), round(P, cutL([[-0.3, y + 0.16], [0, y + 0.16, 0.02], [0, y - 0.1]]), w, d, { color: LIGHT });
    round(P, [[-0.3, y], [-0.3, y + 1.02]], w, d, { color: LIGHT }), P.block(0, y - 0.3, 0, w - 0.2, 0.32, d - 0.2, STONE, { r: 0.02 });
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.block(i * (w / 2 - 0.16), y, j * (d / 2 - 0.16), 0.62, 1.16, 0.62, LIGHT, { r: 0.03 }), finial(M, i * (w / 2 - 0.16), y + 1.16, j * (d / 2 - 0.16), 0.55);
  }
  /** A street lamp. */
  const lamppost = (m) => stamp("lamppost", m, (M) => {
    const I = M("iron"), G = M("gold");
    I.lathe(0, 0, 0, [[0.055, 3.3], [0.07, 1.4, 1], [0.12, 1.25, 1], [0.12, 1.1, 1], [0.085, 1.0, 1], [0.13, 0.5, 1], [0.2, 0.4, 1], [0.2, 0.28], [0.26, 0.24, 1], [0.27, 0]], { seg: 14, color: GREEN });
    for (const y of [1.18, 3.05]) G.lathe(0, y, 0, [[0.07, 0.1], [0.12, 0.06, 1], [0.12, 0.03, 1], [0.07, 0]], { seg: 14, color: GOLD });
    for (const s of [-1, 1]) tube(I, [[0, 2.95, 0], [s * 0.2, 2.86, 0], [s * 0.36, 2.98, 0], [s * 0.3, 3.1, 0]], 0.022, GREEN, 10, 5);
    I.lathe(0, 3.3, 0, [[0.03, 0.98], [0.1, 0.9, 1], [0.27, 0.72, 1], [0.3, 0.66]], { seg: 6, color: GREEN }), I.lathe(0, 3.24, 0, [[0.2, 0.1], [0.08, 0]], { seg: 6, color: GREEN }), G.lathe(0, 4.22, 0, CAP.map(([r, h, f]) => [r * 0.36, h * 1.0, f]), { seg: 10, color: GOLD });
    M("lamp").lathe(0, 3.32, 0, [[0.24, 0.66], [0.17, 0]], { seg: 6 });
  });
  const bench = (m) => stamp("bench", m, (M) => {
    const W = M("wood"), I = M("iron");
    for (const x of [-0.95, 0.95]) tube(I, [[x, 0, 0.3], [x, 0.24, 0.22], [x, 0.46, 0.28], [x, 0.48, -0.16], [x, 0.98, -0.34]], 0.032, GREEN, 18, 6), tube(I, [[x, 0, -0.34], [x, 0.24, -0.2], [x, 0.46, -0.16]], 0.032, GREEN, 8, 6), tube(I, [[x, 0.46, 0.28], [x, 0.7, 0.3], [x, 0.74, 0.06], [x, 0.72, -0.24]], 0.026, GREEN, 12, 6);
    for (let k = 0; k < 5; k++) W.block(0, 0.48, 0.25 - k * 0.1, 2.1, 0.04, 0.082, OAK, { r: 0.01, bottom: true });
    for (let k = 0; k < 3; k++) W.block(0, 0.6 + k * 0.13, -0.215 - k * 0.045, 2.1, 0.1, 0.035, OAK, { r: 0.01, bottom: true });
  });

  const ranged = [], rooms = []; // (what's drawn whole only near you)
  let rx = 1e9, rz = 1e9;
  /** Every frame, with where you are: sorts what's near from what's far, when you've moved a few meters. */
  function update(x, z) {
    if (Math.hypot(x - rx, z - rz) < 5) return;
    (rx = x), (rz = z);
    for (const R of ranged) {
      let a = 0, b = 0;
      for (const m of R.list) { const e = m.elements, d = Math.hypot(e[12] + BX - x, e[14] + BZ - z); if (d < R.reach) { for (const I of R.whole) I.setMatrixAt(a, m); a++; } else if (R.far.length) { for (const I of R.far) I.setMatrixAt(b, m); b++; } }
      for (const [L, n] of [[R.whole, a], [R.far, b]]) for (const I of L) (I.count = n), (I.visible = n > 0), (I.instanceMatrix.needsUpdate = true);
    }
    for (const o of rooms) o.mesh.visible = Math.hypot(o.x - x, o.z - z) < o.reach;
  }
  /** All of it into meshes: in steps (engine/breath.js), or at once. */
  function* finishing() {
    for (const [k, M] of bins) { yield; const n = k.split("|")[0]; if (M.faces) add(new THREE.Mesh(keep(M.geo()), MAT[n]), { cast: n !== "glass" && n !== "pane" && n !== "lamp" }).name = `ct-${k}`; }
    for (const [k, { build, o, list }] of stamps) {
      yield;
      const { reach = 0, far = null, ...how } = o, kind = (fn) => { const L = new Map(); fn((n) => L.get(n) ?? L.set(n, mesher()).get(n)); return [...L].map(([n, M]) => { const I = add(new THREE.InstancedMesh(keep(M.geo()), MAT[n], list.length), { cast: n !== "pane" && n !== "lamp", ...how }); list.forEach((m, i) => I.setMatrixAt(i, m)), I.computeBoundingSphere(), (I.name = `ct-${k}-${n}`); return I; }); };
      const whole = kind(build);
      if (reach) (ranged.push({ list, reach, whole, far: far ? kind(far) : [] }));
    }
    if (cloth.idx.length) { // awnings
      const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(cloth.pos, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(cloth.col, 3)), g.setAttribute("aFlap", new THREE.Float32BufferAttribute(cloth.flap, 3)), g.setIndex(cloth.idx), g.computeVertexNormals();
      add(new THREE.Mesh(g, keep(sailcloth({ sun, low, name: "awning" }))));
    }
    for (const [g, x, z] of wares) { const m = add(new THREE.Mesh(keep(g), MAT.goods)); (m.name = "ct-wares"), rooms.push({ mesh: m, x: x + BX, z: z + BZ, reach: 95 }); }
    if (marks.length) { // the Send mark, on its gilt rounds
      const map = keep(picture(256, 256, (g, done) => withMark((img) => (g.drawImage(img, 0, 0, 256, 256), done())))), I = add(new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1)), keep(new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.4, roughness: 0.4, metalness: 0.2, name: "ct-mark" })), marks.length), { cast: false });
      marks.forEach(([m, s], i) => I.setMatrixAt(i, m.clone().multiply(new THREE.Matrix4().makeScale(s, s, s)))), I.computeBoundingSphere();
    }
    if (flames.length) { const f = keep(fires(flames)); root.add(f), keep(f.geometry), keep(f.material); }
  }
  const finish = () => atOnce(finishing());
  return { MAT, keep, add, put, pose, shift, set, stamp, cutL, along, round, face, tube, ball, jewel, finial, sheet, awning, win, col, brazier, flowers, spray, goods, boothOf, shell, porch, hip, dome, doors, balustrade, slab, plank, frame, sconce, lamppost, bench, flames, marks, porchPosts, finish, finishing, update, dispose() { root.removeFromParent(); for (const o of trash) o.dispose?.(); } };
}
