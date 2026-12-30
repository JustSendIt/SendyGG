// What the Send Colosseum stands in (UNIVERSE.md §4 "The Send Colosseum"): a plaza of great worn slabs with its trees,
// lamps and benches (shape.js PLAZA: solid too), meadows round it, roads to the two gates, and an old city on its hills to
// the haze: tiled roofs, a white temple, an aqueduct striding in from the north.
//   const G = createGrounds({ scene, phone, light, night, tier })   G.update(dt, t, eye)   G.dispose()
import * as THREE from "three";
import { atOnce } from "../../engine/breath.js";
import { landMaterial } from "../../engine/land.js";
import { createBigTrees } from "../../engine/bigtrees.js";
import { createTufts } from "../../engine/tufts.js";
import { createBuildings } from "../../racing/buildings.js";
import { neon } from "../mats.js";
import { createWind } from "../wind.js";
import { surfaces } from "../royale/placed.js";
import { CENTER, OUTER, SAND } from "./rules.js";
import { PLAZA } from "./shape.js";
import { arch, column, entablature, mesher } from "./mason.js";
import { travertine } from "./surfaces.js";

const TAU = Math.PI * 2, PAVED = 52, FLAT = 176; // m: how far the slabs run past the sand's edge; how far all is level
const clamp = (v) => Math.max(0, Math.min(1, v)), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const LIGHT = "#e9dcc2", STONE = "#dccba8", MARBLE = "#f0ebe0", BRONZE = "#8a6a38";

/** The hills: level round the plaza, seven low ones for the city, mountains at the end of it all. (x, z from the middle) */
const HILLS = [[-330, -120, 46, 150], [-250, 240, 34, 130], [90, 380, 40, 170], [380, 190, 52, 170], [420, -200, 44, 160], [120, -430, 36, 180], [-160, -400, 58, 150]];
export function hillAt(x, z) {
  const d = Math.hypot(x, z), out = smooth(FLAT, FLAT + 130, d);
  if (!out) return -0.012;
  let h = 3 * Math.sin(x * 0.011 + 1) * Math.cos(z * 0.013) + 2 * Math.sin((x + z) * 0.021);
  for (const [hx, hz, k, r] of HILLS) h += k * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (r * r * 0.5));
  const a = Math.atan2(z, x), far = smooth(1100, 3300, d);
  return (h + 3) * out + far * (170 + 130 * Math.sin(a * 5 + 1.3) + 90 * Math.sin(a * 11 + d * 0.0016) + 60 * Math.sin(a * 23 + d * 0.003)) - 0.012;
}

export const createGrounds = (o) => atOnce(groundSteps(o));
/** The same a step at a time (engine/breath.js inSteps()). */
export function* groundSteps({ scene, phone = false, light = null, night = 0, tier = 3 }) {
  const root = new THREE.Group(), disposables = [], keep = (o) => (disposables.push(o), o), low = phone || tier < 2;
  root.name = "colosseum-grounds", scene.add(root);
  let seed = 991;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), R = (a, b) => a + (b - a) * rnd();
  const add = (g, m, { cast = false, receive = true } = {}) => { const o = new THREE.Mesh(keep(g), m); (o.castShadow = cast && !phone), (o.receiveShadow = receive), (o.matrixAutoUpdate = false), root.add(o); return o; };

  yield;
  // --- the slabs and the country: one net of ellipses, the sand's own, wider and wider ---
  const net = (ks, n, heightAt, material) => {
    const pos = [], rd = [], idx = [];
    ks.forEach(([a, b], j) => { for (let i = 0; i <= n; i++) { const t = ((i % n) / n) * TAU, x = Math.cos(t) * a, z = Math.sin(t) * b; pos.push(CENTER.x + x, heightAt(x, z), CENTER.z + z), rd.push(999 - 900 * (Math.hypot(x, z) > FLAT ? 1 : 0)); if (j < ks.length - 1 && i < n) { const k = j * (n + 1) + i; idx.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1); } } });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("aRd", new THREE.Float32BufferAttribute(rd, 1)), g.setIndex(idx), g.computeVertexNormals();
    { const N = g.attributes.normal; if (N.getY(0) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx), g.computeVertexNormals(); } for (let j = 0; j < ks.length; j++) { const a = j * (n + 1), b = a + n, v = new THREE.Vector3().fromBufferAttribute(N, a).add(new THREE.Vector3().fromBufferAttribute(N, b)).normalize(); N.setXYZ(a, v.x, v.y, v.z), N.setXYZ(b, v.x, v.y, v.z); } }
    return add(g, material);
  };
  const slabs = keep(landMaterial({ a: ["Concrete034", 0.31, "#c9b893", "#ab9b7c"], b: ["Ground054", 0.33, "#8d7a5a"], slabs: 2.3, bare: 0.12, verge: 0, turf: false, sheen: 0 }, { low }));
  const meadow = keep(landMaterial({ a: ["Grass004", 0.4, "#7d8a3e", "#5f7434"], b: ["Ground054", 0.33, "#9a8058"], rock: ["#b9ab92", "#7a6f5e"], steep: [0.3, 0.5], bare: 0.4, verge: 0, sheen: 0.2 }, { low }));
  net([[SAND.a - 0.4, SAND.b - 0.4], ...[8, 20, 30, 40, PAVED].map((o) => [SAND.a + o, SAND.b + o])], phone ? 96 : 160, () => -0.012, slabs);
  {
    const n = low ? 34 : 74, ks = Array.from({ length: n + 1 }, (_, j) => { const f = 60 ** (j / n); return [(SAND.a + PAVED) * f, (SAND.b + PAVED) * f * (1 + 0.12 * smooth(0, 1, j / n))]; });
    net(ks, low ? 120 : 280, hillAt, meadow).name = "far-land";
  }
  yield;
  const stone = keep(travertine("plaza", { low: phone })), marble = keep(travertine("plaza-marble", { pits: 0.3, rough: 0.5, wear: 0.5, low: phone })), S = keep(surfaces({ low: phone, wear: 1 }));
  const M = new Map(), G = (k) => M.get(k) ?? M.set(k, mesher()).get(k), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const pose = (x, y, z, yaw = 0, s = 1) => m4.compose(new THREE.Vector3(CENTER.x + x, y, CENTER.z + z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(s, s, s)).clone();
  const many = (g, mat, list, { cast = true } = {}) => { if (!list.length) return null; const I = new THREE.InstancedMesh(keep(g), mat, list.length); list.forEach((m, i) => I.setMatrixAt(i, m)), (I.castShadow = cast && !phone), (I.receiveShadow = true), (I.matrixAutoUpdate = false), I.computeBoundingSphere(), root.add(I); return I; };
  // its curb, and the gates' roads out over the meadow, a curb down each side
  {
    const n = phone ? 96 : 200, stops = Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * TAU, a = SAND.a, b = SAND.b, c = Math.cos(t), s = Math.sin(t), l = Math.hypot(c / a, s / b); return { at: (o, y) => [CENTER.x + c * (a + o), y, CENTER.z + s * (b + o)], n: [c / a / l, s / b / l], u: i * 1.35 }; });
    G("stone").sweep([[PAVED - 0.22, -0.02], [PAVED - 0.2, 0.05], [PAVED + 0.2, 0.05], [PAVED + 0.24, -0.02]], stops, { color: LIGHT });
    const cob = keep(S.finFor("mat:cobble").clone());
    (cob.onBeforeCompile = S.finFor("mat:cobble").onBeforeCompile), (cob.customProgramCacheKey = S.finFor("mat:cobble").customProgramCacheKey);
    for (const s of [-1, 1]) {
      const r = mesher(), x0 = SAND.a + PAVED - 0.6, w = 5.5;
      for (let i = 0; i < 44; i++) { const a = x0 + i * 9, b = a + 9, y0 = Math.max(hillAt(s * a, 0), 0) + 0.02, y1 = Math.max(hillAt(s * b, 0), 0) + 0.02, P = (x, z, y) => [CENTER.x + s * x, y, CENTER.z + z]; for (let k = 0; k < 2; k++) r.quad(P(a, (k - 1) * w, y0), P(b, (k - 1) * w, y1), P(b, k * w, y1), P(a, k * w, y0), [0, 1, 0], "#fff", { u0: a / 2 }); if (i < 20) for (const e of [-1, 1]) G("stone").block(CENTER.x + s * (a + 4.5), y0 - 0.05, CENTER.z + e * (w + 0.12), 8.96, 0.12, 0.3, LIGHT, { r: 0.03 }); }
      const g = r.geo(), u = g.attributes.uv;
      for (let i = 0; i < u.count; i++) u.setXY(i, (s * g.attributes.position.getX(i)) / 2, g.attributes.position.getZ(i) / 2);
      add(g, cob);
    }
  }

  yield;
  // --- on the plaza: lamps, bollards, benches, urns ---
  {
    const L = mesher(), C = mesher(), glow = mesher(), at = PLAZA.lamps.map(([x, z]) => pose(x, 0, z, Math.atan2(x, z)));
    L.lathe(0, 0, 0, [[0.03, 4.0], [0.05, 3.6, 1], [0.055, 1.5, 1], [0.08, 1.36, 1], [0.06, 1.2], [0.1, 1.1, 1], [0.12, 0.7, 1], [0.2, 0.42, 1], [0.24, 0.3], [0.3, 0.26], [0.32, 0]], { seg: phone ? 8 : 16, color: BRONZE });
    for (const s of [-1, 1]) L.take(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 3.5], [0.28, 3.42], [0.5, 3.62], [0.5, 3.8]].map(([a, y]) => new THREE.Vector3(s * a, y, 0))), 14, 0.026, 6), BRONZE);
    for (const [x, y, k] of [[-0.5, 3.8, 1], [0.5, 3.8, 1], [0, 4.0, 1.25]]) {
      L.lathe(x, y, 0, [[0.06 * k, 0.05], [0.13 * k, 0.03], [0.13 * k, 0]], { seg: 8, color: BRONZE }), C.lathe(x, y + 0.05, 0, [[0.09 * k, 0.4 * k], [0.19 * k, 0.24 * k], [0.12 * k, 0]], { seg: 6, color: "#f2f4ff" }), glow.take(new THREE.SphereGeometry(0.075 * k, 10, 8), "#fff", new THREE.Matrix4().makeTranslation(x, y + 0.24 * k, 0));
      L.lathe(x, y + 0.05 + 0.4 * k, 0, [[0, 0.24 * k], [0.02 * k, 0.12 * k, 1], [0.11 * k, 0.03 * k], [0.11 * k, 0]], { seg: 6, color: "#e2bd5e" });
    }
    many(L.geo(), S.finFor("gold"), at), many(C.geo(), S.finFor("crystal"), at, { cast: false }), many(glow.geo(), neon("#ffd9a0", 1.2 + 2.6 * night), at, { cast: false });
    const P = mesher();
    P.lathe(0, 0, 0, [[0, 1.42], [0.2, 1.38, 1], [0.3, 1.24, 1], [0.33, 1.1], [0.37, 1.08], [0.37, 1.0], [0.34, 0.98], [0.36, 0.24], [0.45, 0.2], [0.45, 0]], { seg: phone ? 12 : 24, color: LIGHT });
    many(P.geo(), stone, PLAZA.posts.map(([x, z]) => pose(x, 0, z)));
    const B = mesher();
    B.block(0, 0.4, 0, 2.5, 0.12, 0.62, MARBLE, { r: 0.03, bottom: true });
    for (const s of [-1, 1]) B.block(s * 0.92, 0, 0, 0.24, 0.4, 0.5, MARBLE, { r: 0.03 }), B.block(s * 0.92, 0.3, 0, 0.36, 0.1, 0.56, MARBLE, { r: 0.03, bottom: true }), B.block(s * 0.92, 0, 0, 0.38, 0.09, 0.56, MARBLE, { r: 0.02 });
    many(B.geo(), marble, PLAZA.benches.map(([x, z, across]) => pose(x, 0, z, across ? 0 : Math.PI / 2)));
    const U = mesher();
    U.block(0, 0, 0, 0.95, 0.5, 0.95, MARBLE, { r: 0.03 }), U.lathe(0, 0.5, 0, [[0.56, 0.95], [0.6, 0.93], [0.58, 0.84, 1], [0.47, 0.74, 1], [0.46, 0.5, 1], [0.36, 0.24, 1], [0.15, 0.13, 1], [0.24, 0.05, 1], [0.27, 0]], { seg: phone ? 14 : 28, color: MARBLE }), U.lathe(0, 1.3, 0, [[0, 0.06], [0.5, 0.02]], { seg: 14, color: "#4a3826" });
    many(U.geo(), marble, PLAZA.pots.map(([x, z]) => pose(x, 0, z)));
  }

  yield;
  // --- trees: the plaza's own rows, then groves on the hills ---
  const trees = createBigTrees(root, { tier: low ? 1 : tier, light });
  for (const kind of ["umbrella", "cypress"]) trees.plant(kind, PLAZA.pines.filter((p) => p[3] === kind).map(([x, z, s]) => ({ x: CENTER.x + x, y: -0.05, z: CENTER.z + z, s: s * (kind === "umbrella" ? 1 : 0.95), ry: x * 3.1 + z })), { cell: 90, near: 70 });
  trees.plant("cypress", PLAZA.pots.map(([x, z]) => ({ x: CENTER.x + x, y: 1.3, z: CENTER.z + z, s: 0.2, ry: x })), { cell: 200, near: 60 });
  {
    const list = { umbrella: [], cypress: [] }, want = low ? 170 : 620;
    for (let k = 0; k < want; k++) { const a = rnd() * TAU, r = 130 + 620 * rnd() ** 1.7, x = Math.cos(a) * r, z = Math.sin(a) * r; if ((Math.abs(z) < 11) || (Math.abs(x) < 122 && Math.abs(z) < 122)) continue; const c = rnd() < 0.42; for (let j = 0; j < (c ? 3 : 1); j++) { const X = x + (j ? R(-7, 7) : 0), Z = z + (j ? R(-7, 7) : 0); if (Math.abs(Z) > 10) list[c ? "cypress" : "umbrella"].push({ x: CENTER.x + X, y: hillAt(X, Z) - 0.3, z: CENTER.z + Z, s: R(0.8, 1.35), ry: rnd() * TAU }); } }
    for (const k of ["umbrella", "cypress"]) {
      yield;
      trees.plant(k, list[k], { cell: 420, near: 60, far: 1500, shadow: false });
    }
  }

  yield;
  // --- the old city on its hills ---
  const town = createBuildings(night, rnd);
  {
    const WALL = ["#e8c99a", "#e0b083", "#d99e78", "#efdcb8", "#e6d2ae", "#d8b48c", "#f1e6cf"], placed = [], free = (x, z, r) => placed.every(([a, b, c]) => Math.hypot(a - x, b - z) > r + c) && !(Math.abs(z) < 26);
    const n = low ? 90 : 330;
    for (let k = 0; k < n * 6 && placed.length < n; k++) {
      const h = HILLS[Math.floor(rnd() * HILLS.length)], a = rnd() * TAU, r = h[3] * Math.sqrt(rnd()) * 0.95, x = h[0] + Math.cos(a) * r, z = h[1] + Math.sin(a) * r, w = R(9, 19), d = R(8, 14);
      if (Math.hypot(x, z) < 205 || !free(x, z, (w + d) * 0.29)) continue;
      placed.push([x, z, (w + d) * 0.29]);
      if (placed.length % 12 === 0) yield;
      const y = Math.min(...[[-1, -1], [1, 1], [1, -1], [-1, 1]].map(([i, j]) => hillAt(x + i * 6, z + j * 6)));
      const o = { x: CENTER.x + x, y, z: CENTER.z + z, w, d, h: R(7, 14) + 1.5, yaw: Math.atan2(x, z) + Math.floor(rnd() * 4) * (Math.PI / 2) + R(-0.2, 0.2), tiled: true, sd: 1 };
      town.house(o, "white", WALL[Math.floor(rnd() * WALL.length)], { near: false });
    }
    yield* town.finishing((g, m) => { const o = new THREE.Mesh(g, m); root.add(o); return o; }, { shadow: false });
  }
  yield;
  { // a white temple on the nearest hill, looking down at the arena
    const [hx, hz] = HILLS[6], x = hx + 8, z = hz + 22, y = hillAt(x, z) - 1, yaw = Math.atan2(-x, -z), t = mesher(), W = 21, D = 34, H = 11;
    for (let k = 0; k < 5; k++) t.block(0, k * 0.55 - 1.2, 0, W + 5 - k, 0.6, D + 5 - k, MARBLE, { r: 0.04 });
    const c = mesher();
    column(c, "corinthian", H, 0.72, { color: MARBLE, half: false, low: true });
    const cg = c.geo(), y0 = 1.6;
    for (let i = 0; i < 6; i++) for (const e of [-1, 1]) t.take(cg, null, new THREE.Matrix4().makeTranslation(-W / 2 + 1 + (i * (W - 2)) / 5, y0, e * (D / 2 - 1)));
    for (let j = 1; j < 9; j++) for (const e of [-1, 1]) t.take(cg, null, new THREE.Matrix4().makeTranslation(e * (W / 2 - 1), y0, -D / 2 + 1 + (j * (D - 2)) / 9));
    cg.dispose(), t.block(0, y0, 0, W - 7, H, D - 9, "#e4d8c0", { r: 0.05 }), t.block(0, y0 + H, 0, W + 0.6, 1.9, D + 0.6, MARBLE, { r: 0.08, bottom: true }), t.block(0, y0 + H + 1.9, 0, W + 1.8, 0.4, D + 1.8, MARBLE, { r: 0.06, bottom: true });
    const yt = y0 + H + 2.3, a = W / 2 + 0.9, b = D / 2 + 0.9, hr = 4.4;
    for (const e of [-1, 1]) { const i = [[-a, yt, e * b], [a, yt, e * b], [0, yt + hr, e * b]].map((p) => t.vert(p, [0, 0, e], [p[0], p[1]], [0, 9, 9], MARBLE)); t.tri(...i, [0, 0, e]), t.quad([e * a, yt, -b], [e * a, yt, b], [0, yt + hr, b], [0, yt + hr, -b], [e * 0.45, 0.89, 0], "#b9664a"); }
    const g = t.geo().applyMatrix4(pose(x, y, z, yaw));
    add(g, marble);
  }
  yield;
  { // the aqueduct: two tiers of arches, down from the north hills toward the city
    const span = 11, g = mesher(), low1 = 15, r = 3.9, s = new THREE.Shape(), tier1 = (H, y, sp, d, z) => { const p = new THREE.Shape(); p.moveTo(-span / 2, 0), p.lineTo(-r, 0), p.lineTo(-r, sp), p.absarc(0, sp, r, Math.PI, 0, true), p.lineTo(r, 0), p.lineTo(span / 2, 0), p.lineTo(span / 2, H), p.lineTo(-span / 2, H), p.closePath(); for (const e of [0, 1]) g.plate(p, e ? z : -z, STONE, { back: !e, curve: 10, y0: y, head: H }); const a = mesher(); arch(a, r, sp, { ring: 0.9, deep: d, n: 13, out: 0.12, low: true, color: LIGHT, inner: "#c4ae86", dark: 0.7, y0: 0 }); const q2 = a.geo().translate(0, y, z); g.take(q2, null), q2.dispose(); g.block(0, y + H, 0, span, 0.55, d + 0.9, LIGHT, { r: 0.05, bottom: true }); };
    tier1(low1, 0, 9.6, 4.2, 2.1), tier1(8.6, low1 + 0.55, 3.6, 3.2, 1.6), g.block(0, low1 + 9.7, 0, span, 1.7, 2.6, STONE, { r: 0.05 });
    const at = [], n = 58, a0 = [-430, -190], a1 = [250, -262];
    for (let i = 0; i < n; i++) { const f = i / (n - 1), len = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]), k = (i * span) / len; if (k > 1) break; const x = a0[0] + (a1[0] - a0[0]) * k, z = a0[1] + (a1[1] - a0[1]) * k; at.push(pose(x, Math.min(0, hillAt(x, z)) - 0.4 + 0 * f, z, Math.atan2(-(a1[1] - a0[1]), a1[0] - a0[0]))); }
    void s, many(g.geo(), stone, at, { cast: false });
  }
  for (const [k, m] of M) {
    yield;
    if (m.faces) add(m.geo(), k === "marble" ? marble : stone);
  }

  yield;
  // --- grass that stands up, round the slabs ---
  const wind = low ? null : createWind({ x0: CENTER.x - 200, z0: CENTER.z - 200, x1: CENTER.x + 200, z1: CENTER.z + 200 });
  let tufts = null;
  if (wind) {
    const still = keep(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)), list = [], A = new THREE.Color("#5b7031"), B = new THREE.Color("#a5a052");
    still.needsUpdate = true;
    const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
    for (let k = 0; k < 26000 && list.length < 9000; k++) { const a = rnd() * TAU, o = PAVED + 0.7 + 62 * rnd() ** 1.5, x = Math.cos(a) * (SAND.a + o), z = Math.sin(a) * (SAND.b + o); if (Math.abs(z) < 6.2 || Math.abs(x) > 132 || Math.abs(z) > 132) continue; const s = R(0.6, 1.35), f = rnd(); list.push({ x: CENTER.x + x, y: -0.02, z: CENTER.z + z, s, ry: rnd() * TAU, root: A, tip: f < 0.5 ? B : A.clone().lerp(B, 0.4) }); }
    tufts = createTufts(root, list, { shared, blades: tier >= 3 ? 15 : 9, far: 58 });
  }
  let look = 0;
  return {
    root,
    update(dt, t, eye, out = true) {
      if (root.visible !== out) root.visible = out;
      if (!out) return;
      trees.update(t), wind?.update(Date.now(), t, 1);
      if ((look -= dt) <= 0) (look = 0.25), trees.cull(eye), tufts?.cull(eye);
    },
    dispose() {
      scene.remove(root), wind?.dispose?.();
      for (const d of disposables) d.dispose?.();
    },
  };
}
