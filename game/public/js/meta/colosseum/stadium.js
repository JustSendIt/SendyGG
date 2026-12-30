// The Send Colosseum, drawn (UNIVERSE.md §4 "The Send Colosseum"; "The look"): an elliptical amphitheatre in the old Roman
// manner, cut in travertine, marble and bronze (mason.js the cutting, surfaces.js the stone, sand, cloth and fire), under
// engine/cinema.js's light. Its shape is shape.js's, shared with its walls (land/colosseum.js):
// - The sand: raked, trodden, printed by every boot that crosses it, the Send mark laid in it, the hypogeum's trapdoors
//   (allPads) the fighters rise from.
// - The cavea: the marble podium (its panels, banners and a line of lime light), the terrace, the lower stands' tiers and
//   stairways, the doorways into the upper stands, the gallery's Corinthian columns under a tiled roof; the Send Box
//   (north) and the Sponsors' Box (south) under their crystal vaults.
// - The facade: three arcaded storeys, Tuscan, Ionic and Corinthian, marble Sendlings in the arches, bronze gates in the
//   lowest; the attic with its windows and shields; the two great gates, SEND COLOSSEUM cut over each.
// - The velarium: masts, ropes and sails moving in the wind, the sun coming through them; open over the sand.
// - A crowd in Send colors, louder when something happens, heard all round the bowl; the gold Colossus of Sendy outside.
// From the sand nobody sees the front, so it isn't drawn then (nor the crowd's backs from the plaza).
//
//   const st = buildStadium({ scene, phone, tier, light, night })   st.update(dt, t, night, eye)   st.cheer(k)
//   st.lift(pads | null)   st.trail (the prints)   st.dispose()
import * as THREE from "three";
import { atOnce } from "../../engine/breath.js";
import { PAL, neon } from "../mats.js";
import { loadGLB } from "../assets.js";
import { bed } from "../ambience.js";
import { createFolk, fanColors, folkBake } from "../folk.js";
import { createNeighbors } from "./neighbors.js";
import { surfaces } from "../royale/placed.js";
import { CENTER, OUTER, PODIUM, SAND, TIERS, allPads } from "./rules.js";
import { AISLES, ATTIC, BALTEUS_Y, DOOR, E, FACADE_D, GATE, LOWER_TOP, PARAPET, STOREYS, TUNNEL_H, UPPER, UPPER_TOP, UPPER_Y, aisleAt, doorAt, halfSteps, inGate } from "./shape.js";
import { arch, column, cut, entablature, mesher } from "./mason.js";
import { bannerPicture, letters, picture, statueOf, withMark } from "./cloths.js";
import { CLOCK, fires, sailcloth, sandMaterial, trail, travertine } from "./surfaces.js";

const TAU = Math.PI * 2;
const BAYS = 64; // the facade's arches round
const TOP = PODIUM.h + PARAPET;
const GOLD = "#e2bd5e", MARBLE = "#f0ebe0", LIGHT = "#e9dcc2", STONE = "#dfcfae", WARM = "#d3bf99", DEEP = "#b79f78", GREEN = "#2f5a41", CREAM = "#f3ead6";

/** The Colossus: the Sendling itself (models/meta/sendling.glb), every mesh of it fused, 1 m tall. */
async function colossusGeometry() {
  const gltf = await loadGLB("/models/meta/sendling.glb"), M = mesher();
  if (!gltf) return null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position) { const g = o.geometry.clone(); g.deleteAttribute("color"), g.deleteAttribute("uv"), g.attributes.normal || g.computeVertexNormals(), M.take(g, GOLD, o.matrixWorld), g.dispose(); } });
  const g = M.geo(), b = g.boundingBox, h = b.max.y - b.min.y || 1;
  return g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2).scale(1 / h, 1 / h, 1 / h);
}

export const buildStadium = (o) => atOnce(stadiumSteps(o));
/** The same a step at a time (engine/breath.js inSteps()). */
export function* stadiumSteps({ scene, phone = false, tier = 3, light = null, night = 0 }) {
  const root = new THREE.Group(), front = new THREE.Group(), bowl = new THREE.Group(), disposables = [], keep = (o) => (disposables.push(o), o);
  root.name = "send-colosseum", root.add(front, bowl), scene.add(root);
  const add = (m, { to = root, cast = true, receive = true } = {}) => { (m.castShadow = cast && !phone), (m.receiveShadow = receive), (m.matrixAutoUpdate = m.isInstancedMesh ? false : m.matrixAutoUpdate), to.add(m); return m; };
  const sun = light ? { dir: light.dir, color: light.key.color, k: Math.min(0.85, light.key.intensity * 0.22) } : { dir: new THREE.Vector3(0.4, 0.8, 0.3).normalize(), color: "#ffe9c8", k: 0.6 };

  yield;
  // --- what it's made of ---
  const S = keep(surfaces({ low: phone, wear: 0.8 })), cutM = (n, o) => keep(travertine(n, { low: phone, ...o }));
  const MAT = {
    ashlar: cutM("ashlar", { course: 0.62, block: 1.36 }), seats: cutM("seats", { course: 50, block: 1.12, joint: 0.5, wear: 1.15 }), plain: cutM("plain", { rough: 0.84 }), marble: cutM("marble", { pits: 0.3, rough: 0.46, wear: 0.45 }), inside: cutM("inside", { course: 0.62, block: 1.36, wear: 0.7 }),
    gold: S.finFor("gold"), bronze: S.finFor("metal"), wood: S.finFor("wood"), iron: S.finFor("painted"), crystal: S.finFor("crystal"), roof: S.finFor("mat:terracotta"),
  };
  (MAT.inside.emissive = new THREE.Color("#ff9a48")), (MAT.inside.emissiveIntensity = 0.05 + 0.1 * night);
  const parts = new Map(), G = (name, to = root) => { const k = `${name}|${to === front ? "f" : to === bowl ? "b" : ""}`; return (parts.get(k) ?? parts.set(k, { name, to, M: mesher() }).get(k)).M; };
  /** Something built where it's easy (its middle at 0, its face to +z), then set where it belongs. */
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), K = new THREE.Vector3();
  const pose = (x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx) => m4.compose(V.set(x, y, z), q.setFromAxisAngle(up, yaw), K.set(sx, sy, sz));
  const set = (matrix, build, to = root) => { const L = new Map(), at = matrix.clone(); build((n) => L.get(n) ?? L.set(n, mesher()).get(n)); for (const [n, M] of L) { const g = M.geo(); G(n, to).take(g, null, at), g.dispose(); } };
  const many = (geo, mat, list, o) => { const I = add(new THREE.InstancedMesh(keep(geo), mat, Math.max(1, list.length)), o); list.forEach((m, i) => I.setMatrixAt(i, m)), (I.count = list.length), I.computeBoundingSphere(); return I; };
  /** The same all round the outside, in arcs: only those whose face you could see are drawn (update). */
  const arcs = [], round = (geo, mat, list, o) => {
    const n = 7, by = Array.from({ length: n }, () => []);
    for (const m of list) { const x = (m.elements[12] - CENTER.x) / (SAND.a + OUTER.off), z = (m.elements[14] - CENTER.z) / (SAND.b + OUTER.off); by[Math.min(n - 1, Math.floor(((Math.atan2(z, x) / TAU + 1) % 1) * n))].push(m); }
    by.forEach((l, i) => { if (!l.length) return; const I = many(i ? geo.clone() : geo, mat, l, o); arcs.push({ I, see: [0.02, 0.5, 0.98].map((f) => { const e = E(((i + f) / n) * TAU, OUTER.off); return [e.x, e.z, e.nx, e.nz]; }) }); });
  };
  const facing = (th, off, y, inward = false) => { const e = E(th, off); return pose(e.x, y, e.z, Math.atan2(e.nx, e.nz) + (inward ? Math.PI : 0)); };

  yield;
  // --- a line round the ellipse: each stop where a profile is carried through ---
  const SEG = phone ? 144 : 256, rings = new Map();
  const ring = (off, n = SEG) => {
    const k = `${off}|${n}`;
    if (rings.has(k)) return rings.get(k);
    const L = [];
    let u = 0, last = null;
    for (let i = 0; i <= n; i++) { const th = (i / n) * TAU, e = E(th, off); last && (u += Math.hypot(e.x - last.x, e.z - last.z)), (last = e), L.push({ th, n: [e.nx, e.nz], u, at: (o, y) => { const p = E(th, o); return [p.x, y, p.z]; } }); }
    rings.set(k, L);
    return L;
  };
  const mid = (L, i) => (L[i].th + L[i + 1].th) / 2;
  const shift = (prof, o, y = 0) => prof.map(([a, b, ...r]) => [a + o, b + y, ...r]);
  /** The same molding, looking in at the sand. */
  const inward = (prof) => prof.map(([a, b, ...r]) => [-a, b, ...r]).reverse();
  const cutR = (prof) => (phone ? prof.map(([a, b, , c]) => [a, b, 0, c]) : cut(prof));

  yield;
  // --- the sand ---
  const T = keep(trail({ phone })), sandMat = keep(sandMaterial({ trail: T, low: phone }));
  {
    const n = 160, R = [0, 0.3, 0.6, 0.85, 0.955, 0.98, 1.012], H = [0, 0, 0, 0, 0, 0.035, 0.12], pos = [], idx = []; // (it lies a little deeper at the wall's foot)
    R.forEach((r, j) => { for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, gate = Math.abs(Math.sin(a) * SAND.b) < GATE + 0.6 ? 0 : 1; pos.push(Math.cos(a) * r * SAND.a, H[j] * gate, Math.sin(a) * r * SAND.b); } });
    for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setIndex(idx), g.computeVertexNormals();
    if (g.attributes.normal.getY(n * 3) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx), g.computeVertexNormals(); }
    add(new THREE.Mesh(g, sandMat), { cast: false }).position.set(CENTER.x, 0.012, CENTER.z);
  }

  yield;
  // --- the podium: its foot, its panels, its cornice, the parapet over the terrace ---
  const open = (L, y) => (i, j) => y[j] && inGate(mid(L, i), 0, 0.3);
  {
    const L = ring(0), low = cutR([[-0.17, 0], [-0.17, 0.3, 0.02], [-0.12, 0.36], [-0.05, 0.44], [0, 0.5], [0, 2.74]]), M = G("marble");
    M.sweep(low, L, { color: MARBLE, foot: 0, head: 3.2, skip: open(L, low.map(() => 1)) });
    M.sweep(cutR([[0, 2.74], [-0.05, 2.78], [-0.05, 2.88], [-0.09, 2.95], [-0.17, 3.03], [-0.21, 3.05], [-0.21, 3.2, 0.018], [-0.1, 3.25], [-0.05, 3.27]]), L, { color: MARBLE, skip: (i) => inGate(mid(L, i), 0, 0.3) });
    M.sweep(cutR([[-0.05, 3.27], [-0.05, 4.24], [-0.1, 4.29], [-0.1, TOP, 0.022], [0.42, TOP, 0.022], [0.42, 4.36], [0.35, 4.33], [0.35, PODIUM.h]]), L, { color: MARBLE, foot: 3.27, head: TOP });
    G("seats").sweep([[0.35, PODIUM.h], [TIERS.first, PODIUM.h]], ring(2.2), { color: LIGHT, v0: 5010 });
  }
  yield;
  // the podium's panels, a pilaster between each: green stone framed in marble, bronze shields and banners by turns
  const PANELS = 36, panels = [], shields = [], banners = [[], []];
  for (let i = 0; i < PANELS; i++) {
    const th = ((i + 0.5) / PANELS) * TAU, box = Math.abs(Math.abs(Math.sin(th)) - 1) < 0.02;
    if (!inGate(th, 0, 2.1)) (i % 2 ? shields : banners[(i >> 1) % 2]).push(facing(th, i % 2 ? -0.07 : -0.26, i % 2 ? 1.62 : 3.02, true).clone()), panels.push(facing(th, 0, 0, true).clone());
  }
  {
    const P = mesher(), g = mesher(), w = 2.36, y0 = 0.72, y1 = 2.52;
    g.quad([-w / 2, y0, 0.012], [w / 2, y0, 0.012], [w / 2, y1, 0.012], [-w / 2, y1, 0.012], [0, 0, 1], "#40705a", { y: [0.2, 0.2, 2, 2] });
    for (const [x, y, a, b] of [[0, y0 - 0.06, w + 0.2, 0.1], [0, y1 - 0.04, w + 0.2, 0.1]]) P.block(x, y, 0.02, a, b, 0.09, MARBLE, { r: 0.014, bottom: true });
    for (const s of [-1, 1]) P.block((s * (w + 0.1)) / 2, y0, 0.02, 0.1, y1 - y0, 0.09, MARBLE, { r: 0.014 });
    P.block(w / 2 + 0.46, 0.5, 0.03, 0.4, 0.12, 0.17, MARBLE, { r: 0.012 }), P.block(w / 2 + 0.46, 0.62, 0.02, 0.32, 1.9, 0.12, MARBLE, { r: 0.012 }), P.block(w / 2 + 0.46, 2.52, 0.03, 0.42, 0.2, 0.2, MARBLE, { r: 0.012, bottom: true });
    many(P.geo(), MAT.marble, panels, { cast: false }), many(g.geo(), keep(cutM("inlay", { rough: 0.3, wear: 0.4, pits: 0.2 })), panels, { cast: false });
    // a bronze shield, the Send mark cast on it
    const s = mesher();
    s.lathe(0, 0, 0, [[0, 0.16, 0], [0.42, 0.13, 1], [0.6, 0.09, 1], [0.62, 0.11], [0.74, 0.1, 1], [0.78, 0.05, 1], [0.78, 0]], { seg: phone ? 20 : 40, color: "#c39a4c" });
    many(s.geo().rotateX(Math.PI / 2), MAT.gold, shields, { cast: false });
    const mark = keep(new THREE.MeshStandardMaterial({ map: keep(picture(256, 256, (g, done) => withMark((img) => (g.drawImage(img, 0, 0, 256, 256), done())))), transparent: true, alphaTest: 0.4, roughness: 0.4, metalness: 0.2 }));
    many(new THREE.PlaneGeometry(0.92, 0.92).translate(0, 0, 0.175), mark, shields, { cast: false });
  }

  yield;
  // --- the stands: ten tiers with their stairways, the wall behind, twelve more, the gallery ---
  const seat = (k, o, y, rise, depth, color, back) => {
    const L = ring(+(o + depth / 2).toFixed(3));
    G("seats").sweep(phone ? [[o, y - rise], [o, y], [o + depth, y]] : [[o, y - rise], [o, y - 0.13], [o - 0.045, y - 0.1], [o - 0.045, y - 0.03, 0], [o - 0.035, y - 0.008, 2], [o - 0.012, y, 2], [o + 0.06, y], [o + depth, y]], L, { color, v0: 50 * k + 10, foot: y - rise, head: y, shade: back });
  };
  for (let k = 0; k < TIERS.n; k++) seat(k, TIERS.first + k * TIERS.depth, PODIUM.h + (k + 1) * TIERS.rise, TIERS.rise, TIERS.depth, k < 2 ? MARBLE : k % 2 ? LIGHT : STONE);
  G("marble").sweep(cutR([[LOWER_TOP - 0.1, LOWER_TOP * 0 + PODIUM.h + TIERS.n * TIERS.rise], [LOWER_TOP - 0.1, BALTEUS_Y - 1.36, 0.015], [LOWER_TOP, BALTEUS_Y - 1.28], [LOWER_TOP, BALTEUS_Y - 0.3], [LOWER_TOP - 0.06, BALTEUS_Y - 0.25], [LOWER_TOP - 0.13, BALTEUS_Y - 0.16], [LOWER_TOP - 0.13, BALTEUS_Y, 0.018], [LOWER_TOP + 0.42, BALTEUS_Y]]), ring(LOWER_TOP), { color: MARBLE, foot: BALTEUS_Y - 1.6, head: BALTEUS_Y });
  for (let k = 0; k < UPPER.n; k++) seat(20 + k, LOWER_TOP + 0.4 + k * UPPER.depth, BALTEUS_Y + (k + 1) * UPPER.rise, UPPER.rise, UPPER.depth, k % 2 ? STONE : WARM);
  yield;
  // the stairways: two steps to each tier, worn paler down the middle
  {
    const g = mesher(), list = [], up2 = [];
    g.block(0, 0, 0, 1.24, 0.25, 0.44, LIGHT, { r: 0.02 });
    for (const s of halfSteps()) list.push(facing(s.th, s.off, s.y0, true).clone());
    for (let k = 0; k < AISLES; k++) for (let i = 1; i < UPPER.n; i++) up2.push(facing(aisleAt(k), LOWER_TOP + 0.4 + i * UPPER.depth - 0.22, BALTEUS_Y + i * UPPER.rise, true).multiply(new THREE.Matrix4().makeScale(1, 1.32, 1)).clone());
    many(g.geo(), MAT.plain, [...list, ...up2], { cast: false });
  }
  // the doorways into the upper stands: a marble frame, the dark of the stair behind, a lamp in it
  for (let k = 0; k < AISLES; k++, yield) set(facing(doorAt(k), DOOR.o0, DOOR.y, true), (M) => {
    const w = DOOR.w / 2, h = DOOR.h, d = DOOR.o1 - DOOR.o0, F = M("marble");
    for (const s of [-1, 1]) F.block(s * (w - 0.2), 0, 0, 0.4, h - 0.5, 0.4, MARBLE, { r: 0.02 }), M("plain").quad([s * w, 0, 0.1], [s * w, 0, -d], [s * w, h - 0.2, -d], [s * w, h - 0.2, 0.1], [s, 0, 0], STONE);
    F.block(0, h - 0.5, 0.02, DOOR.w + 0.12, 0.22, 0.46, MARBLE, { r: 0.02, bottom: true }), F.block(0, h - 0.28, 0.04, DOOR.w + 0.36, 0.16, 0.62, MARBLE, { r: 0.02, bottom: true }), M("plain").block(0, h - 0.24, -d / 2, DOOR.w, 0.14, d, WARM, { r: 0.02 });
    M("inside").quad([-w + 0.4, 0, -1.6], [w - 0.4, 0, -1.6], [w - 0.4, h - 0.5, -1.6], [-w + 0.4, h - 0.5, -1.6], [0, 0, 1], "#6d5a41"), M("inside").quad([-w + 0.4, h - 0.5, 0], [w - 0.4, h - 0.5, 0], [w - 0.4, h - 0.5, -1.6], [-w + 0.4, h - 0.5, -1.6], [0, -1, 0], "#5c4a35");
    for (const s of [-1, 1]) M("inside").quad([s * (w - 0.4), 0, 0], [s * (w - 0.4), 0, -1.6], [s * (w - 0.4), h - 0.5, -1.6], [s * (w - 0.4), h - 0.5, 0], [-s, 0, 0], "#8a7453", { k: [1, 0.45, 0.45, 1] });
  }, bowl);

  yield;
  // --- the bays, by equal steps round the outside ---
  const outerAt = (() => {
    const n = 2048, len = [0];
    let p = E(0, OUTER.off);
    for (let i = 1; i <= n; i++) { const e = E((i / n) * TAU, OUTER.off); len.push(len[i - 1] + Math.hypot(e.x - p.x, e.z - p.z)), (p = e); }
    return (f) => { const want = f * len[n]; let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; len[m] < want ? (lo = m) : (hi = m); } return ((lo + (want - len[lo]) / Math.max(1e-6, len[hi] - len[lo])) / n) * TAU; };
  })();
  const bayTh = Array.from({ length: BAYS + 1 }, (_, i) => outerAt(i / BAYS)), chord = (i) => { const a = E(bayTh[i], OUTER.off), b = E(bayTh[i + 1], OUTER.off); return { a, b, l: Math.hypot(a.x - b.x, a.z - b.z) }; };
  const w0 = chord(0).l, bays = Array.from({ length: BAYS }, (_, i) => { const { a, b, l } = chord(i), tm = (bayTh[i] + bayTh[i + 1]) / 2, yaw = Math.atan2(-(b.z - a.z), b.x - a.x) + Math.PI, x = (a.x + b.x) / 2, z = (a.z + b.z) / 2; return { i, tm, x, z, yaw: Math.sin(yaw) * (x - CENTER.x) + Math.cos(yaw) * (z - CENTER.z) > 0 ? yaw : yaw + Math.PI, sx: l / w0, gate: inGate(tm, OUTER.off, 1.2), a }; });
  const bayM = (b, y) => pose(b.x, y, b.z, b.yaw, b.sx, 1, 1).clone(), edgeM = (b, y, off = OUTER.off) => facing(bayTh[b.i], off, y).clone();

  yield;
  // --- the gallery round the top: columns, a tiled roof, lamps between them ---
  {
    const y1 = UPPER_Y + 4.5, M = G("inside", bowl);
    G("seats").sweep([[UPPER_TOP, UPPER_Y], [UPPER_TOP + 2.35, UPPER_Y]], ring(25.6), { color: WARM, v0: 4010 });
    M.sweep([[UPPER_TOP + 2.35, UPPER_Y], [UPPER_TOP + 2.35, y1 + 0.9]], ring(26.75), { color: "#b8895c", foot: UPPER_Y, shade: (i, j, e) => (e ? 0.4 : 0.85) });
    M.sweep([[UPPER_TOP + 2.35, y1 + 0.4], [UPPER_TOP + 0.05, y1 + 0.4]], ring(25.6), { color: "#8d7350", shade: (i, j, e) => (e ? 0.75 : 0.35) });
    const ent = entablature(y1 - 0.02, 0.98, 0.36);
    G("marble").sweep(shift(inward(ent), UPPER_TOP + 0.12), ring(24.5), { color: MARBLE });
    G("plain").sweep([[UPPER_TOP + 0.62, y1], [UPPER_TOP + 0.05, y1]], ring(24.7), { color: LIGHT, shade: () => 0.7 });
    // tiles: a scan of them, a tile's length up the slope
    const R = mesher(), L = ring(26.4), o0 = UPPER_TOP - 0.34, o1 = OUTER.off - FACADE_D + 0.05, ya = y1 + 0.99, yb = y1 + 2.35;
    R.sweep([[o0, ya - 0.1], [o0, ya], [o1, yb]], L.map((s) => ({ ...s, u: s.u / 2 })), { color: "#fff", v0: 0 });
    { const g = R.geo(), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setY(i, u.getY(i) / 2); add(new THREE.Mesh(keep(g), MAT.roof), { to: bowl }); }
    M.sweep([[OUTER.off - FACADE_D, y1 + 2.2], [OUTER.off - FACADE_D, OUTER.h]], ring(28.4), { color: STONE, foot: y1 + 2.2, head: OUTER.h });
    const c = mesher();
    column(c, "corinthian", 4.5, 0.25, { color: MARBLE, shaft: "#8fa294", half: false, low: true });
    many(c.geo(), MAT.marble, bays.map((b) => edgeM(b, UPPER_Y, UPPER_TOP + 0.36)), { to: bowl });
  }

  yield;
  // --- the facade: three arcades, each its own order, and the attic ---
  const ORDERS = ["tuscan", "ionic", "corinthian"], ENT = [1.22, 1.12, 1.12], colR = [0.4, 0.36, 0.34];
  for (const [k, st] of STOREYS.entries()) {
    yield;
    const H = st.h - ENT[k] + 0.03, r = (w0 * (k ? 0.56 : 0.6)) / 2, spring = k ? 2.95 : 3.42, w = w0 / 2, W = mesher(), C = mesher(), s = new THREE.Shape(), ped = k ? 0.98 : 0.16;
    s.moveTo(-w - 0.02, 0), s.lineTo(-r, 0), s.lineTo(-r, spring), s.absarc(0, spring, r, Math.PI, 0, true), s.lineTo(r, 0), s.lineTo(w + 0.02, 0), s.lineTo(w + 0.02, H), s.lineTo(-w - 0.02, H), s.closePath();
    W.plate(s, 0, STONE, { curve: phone ? 6 : 14, head: H });
    arch(C, r, spring, { ring: 0.46, deep: FACADE_D, n: phone ? 9 : 15, color: LIGHT, inner: WARM, low: phone });
    if (k) C.block(0, 0, -0.62, 1.15, 0.5, 1.15, LIGHT, { r: 0.03 });
    const list = bays.filter((b) => k || !b.gate).map((b) => bayM(b, st.y0));
    many(W.geo(), MAT.ashlar, list, { to: front }), round(C.geo(), MAT.plain, list, { to: front, cast: false });
    // the column between two arches, on its pedestal
    const c = mesher(), P = mesher();
    P.block(0, 0, 0, 1.12, ped * 0.2, 0.96, LIGHT, { r: 0.02 }), k && P.block(0, ped * 0.2, 0, 0.98, ped * 0.62, 0.84, LIGHT, { r: 0.015 }), k && P.block(0, ped * 0.82, 0, 1.12, ped * 0.18, 0.96, LIGHT, { r: 0.02, bottom: true });
    column(c, ORDERS[k], H - ped, colR[k], { color: LIGHT, low: phone || k > 0 });
    const g = c.geo().translate(0, ped, 0.06), edges = bays.filter((b) => k || !(b.gate || bays[(b.i + BAYS - 1) % BAYS].gate)).map((b) => edgeM(b, st.y0));
    round(g, MAT.plain, edges, { to: front, cast: false }), round(P.geo(), MAT.plain, edges, { to: front, cast: false });
    const top = shift(entablature(st.y0 + st.h - ENT[k], ENT[k], 0.62), OUTER.off + 0.1);
    G("plain", front).sweep(top, ring(OUTER.off, phone ? 128 : 192), { color: LIGHT });
  }
  {
    const H = ATTIC.h - 0.9, w = w0 / 2, sq = (a, y, b) => { const p = new THREE.Path(); p.moveTo(-a, y), p.lineTo(a, y), p.lineTo(a, y + b), p.lineTo(-a, y + b), p.closePath(); return p; };
    for (const odd of [0, 1]) {
      yield;
      const s = new THREE.Shape(), W = mesher(), C = mesher(), list = bays.filter((b) => b.i % 2 === odd).map((b) => bayM(b, ATTIC.y0));
      s.moveTo(-w - 0.02, 0), s.lineTo(w + 0.02, 0), s.lineTo(w + 0.02, H), s.lineTo(-w - 0.02, H), s.closePath();
      if (odd) {
        s.holes.push(sq(0.62, 2.1, 1.55));
        for (const [x, y, a, b] of [[0, 1.94, 1.66, 0.16], [0, 3.65, 1.62, 0.17], [0, 3.82, 1.9, 0.14]]) C.block(x, y, 0.05, a, b, 0.34, LIGHT, { r: 0.018, bottom: true });
        for (const e of [-1, 1]) C.block(e * 0.71, 2.1, 0.03, 0.18, 1.55, 0.2, LIGHT, { r: 0.015 }), C.quad([e * 0.62, 2.1, 0], [e * 0.62, 2.1, -1], [e * 0.62, 3.65, -1], [e * 0.62, 3.65, 0], [-e, 0, 0], WARM, { k: [0.9, 0.3, 0.3, 0.9] });
        C.quad([-0.62, 2.1, 0], [0.62, 2.1, 0], [0.62, 2.1, -1], [-0.62, 2.1, -1], [0, 1, 0], WARM), C.quad([-0.62, 2.1, -1], [0.62, 2.1, -1], [0.62, 3.65, -1], [-0.62, 3.65, -1], [0, 0, 1], "#241c14");
      }
      W.plate(s, 0, STONE, { head: H });
      many(W.geo(), MAT.ashlar, list, { to: front }), odd && many(C.geo(), MAT.plain, list, { to: front, cast: false });
    }
    // flat pilasters with their capitals, the masts' brackets, bronze shields between the windows
    const P = mesher(), sh = mesher();
    P.block(0, 0, 0.02, 1.02, 0.3, 0.36, LIGHT, { r: 0.02 }), P.block(0, 0.3, 0, 0.78, H - 0.86, 0.26, LIGHT, { r: 0.015 }), P.block(0, H - 0.56, 0.02, 0.92, 0.36, 0.34, LIGHT, { r: 0.05, bottom: true }), P.block(0, H - 0.2, 0.03, 1.06, 0.2, 0.42, LIGHT, { r: 0.02, bottom: true });
    for (const e of [-1, 0, 1]) P.block(w0 / 2 + e * 1.35, 4.35, 0.2, 0.42, 0.24, 0.5, LIGHT, { r: 0.02, bottom: true }), P.block(w0 / 2 + e * 1.35, 4.05, 0.12, 0.36, 0.3, 0.3, LIGHT, { r: 0.04, bottom: true });
    many(P.geo(), MAT.plain, bays.map((b) => edgeM(b, ATTIC.y0)), { to: front, cast: false });
    sh.lathe(0, 0, 0, [[0, 0.2, 0], [0.24, 0.17, 1], [0.3, 0.1, 1], [0.86, 0.09, 1], [0.92, 0.12], [1.06, 0.1, 1], [1.1, 0]], { seg: phone ? 20 : 40, color: "#b98f45" });
    many(sh.geo().rotateX(Math.PI / 2), MAT.gold, bays.filter((b) => b.i % 2 === 0).map((b) => bayM(b, ATTIC.y0 + 2.85).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.02))), { to: front, cast: false });
    G("plain", front).sweep(shift(entablature(OUTER.h - 0.9, 0.9, 0.6), OUTER.off + 0.06), ring(OUTER.off, phone ? 128 : 192), { color: LIGHT });
    G("plain").sweep([[OUTER.off - FACADE_D, OUTER.h], [OUTER.off + 0.3, OUTER.h]], ring(OUTER.off, phone ? 128 : 192), { color: STONE });
  }
  yield;
  // the blocks under each cornice
  if (!phone) {
    const g = mesher(), list = [];
    g.block(0, 0, 0.1, 0.17, 0.13, 0.22, LIGHT, { r: 0.012, bottom: true });
    [...STOREYS.map((s, k) => [s.y0 + s.h - ENT[k] * 0.25, 0.3]), [OUTER.h - 0.225, 0.28]].forEach(([y, o]) => { for (let i = 0; i < BAYS * 13; i++) list.push(facing(outerAt((i + 0.5) / (BAYS * 13)), OUTER.off + 0.1 + o, y - 0.13).clone()); });
    many(g.geo(), MAT.plain, list, { to: front, cast: false });
  }
  yield;
  // the walk round under the stands, seen through the arches: its wall, its vaults, its lamps; bronze gates in the lowest arches
  {
    const amb = OUTER.off - FACADE_D - 2.6, o1 = OUTER.off - FACADE_D, M = G("inside", front), L = ring(amb, 128);
    M.sweep([[amb, UPPER_Y], [amb, 0]].map(([o, y]) => [o, y]), L, { color: "#a98c63", foot: 0, shade: () => 0.62, skip: (i) => Math.abs(E(mid(L, i), amb).z - CENTER.z) < GATE + 0.9 });
    for (const [k, st] of STOREYS.entries()) {
      const y = st.y0 + st.h - 0.3;
      if (y < UPPER_Y + 3) M.sweep([[o1, y - 0.95], [o1 - 0.35, y - 0.4, 1], [o1 - 1.3, y, 1], [amb + 0.35, y - 0.4, 1], [amb, y - 0.95]], L, { color: "#a98c63", shade: () => 0.5 });
      if (k) M.sweep([[amb, st.y0], [OUTER.off, st.y0]], L, { color: "#b79b70", shade: () => 0.6 });
    }
    const g = mesher(), r = (w0 * 0.6) / 2, sp = 3.42, B = "#5f4a2c";
    for (let i = -6; i <= 6; i++) { const x = (i / 6.6) * r, y = sp + Math.sqrt(Math.max(0, r * r - x * x)) - 0.02; g.lathe(x, 0.05, 0, [[0.022, y - 0.05], [0.022, 0]], { seg: phone ? 5 : 8, color: B }); }
    for (const y of [0.16, 1.35, 2.5, sp]) g.block(0, y, 0, r * 2, 0.09, 0.07, B, { r: 0.012, bottom: true });
    if (!phone) for (let i = -5.5; i <= 5.5; i++) g.take(new THREE.TorusGeometry(0.1, 0.016, 4, 10), B, new THREE.Matrix4().makeTranslation((i / 6.6) * r, 1.93, 0)), g.take(new THREE.TorusGeometry(0.1, 0.016, 4, 10), B, new THREE.Matrix4().makeTranslation((i / 6.6) * r, 2.97, 0));
    round(g.geo(), MAT.bronze, bays.filter((b) => !b.gate).map((b) => bayM(b, 0).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.9))), { to: front, cast: false });
  }

  yield;
  // --- the tunnels under the stands, and the two great gates at their ends ---
  const flames = [], brass = [];
  for (const side of [1, -1]) {
    yield;
    const x0 = CENTER.x + side * (SAND.a - 0.02), x1 = CENTER.x + side * (SAND.a + OUTER.off - 1.1), len = Math.abs(x1 - x0), n = 12, sp = 2.5, R = (GATE * GATE + (TUNNEL_H - sp) ** 2) / (2 * (TUNNEL_H - sp)), a = Math.asin(GATE / R);
    const curve = (d) => { const P = [[-GATE + d, 0], [-GATE + d, sp]]; for (let i = 1; i < 14; i++) { const t = -a + (2 * a * i) / 14; P.push([Math.sin(t) * (R - d), TUNNEL_H - R + Math.cos(t) * (R - d)]); } P.push([GATE - d, sp], [GATE - d, 0]); return P; };
    const M = G("inside"), C0 = curve(0), dark = (f) => 0.42 + 0.58 * Math.abs(2 * f - 1) ** 1.7;
    for (let j = 0; j < n; j++) {
      const f0 = j / n, f1 = (j + 1) / n, xa = x0 + (x1 - x0) * f0, xb = x0 + (x1 - x0) * f1;
      let v = 0;
      for (let i = 0; i < C0.length - 1; i++) {
        const [z0, y0] = C0[i], [z1, y1] = C0[i + 1], l = Math.hypot(z1 - z0, y1 - y0), N = [0, -(z1 - z0) / l * 1, 0], nz = (y1 - y0) / l, ny = -(z1 - z0) / l;
        N[1] = ny, N[2] = nz;
        M.quad([xa, y0, CENTER.z + z0], [xb, y0, CENTER.z + z0], [xb, y1, CENTER.z + z1], [xa, y1, CENTER.z + z1], N, WARM, { u0: f0 * len, v0: v, y: i === 0 || i === C0.length - 2 ? [y0, y0, y1, y1] : [9, 9, 9, 9], k: [dark(f0), dark(f1), dark(f1), dark(f0)] }), (v += l);
      }
      if (j % 2 === 0 || !j) continue;
      // a rib of cut stone at every other step, a brazier on each side of it
      const x = xa, d = 0.13, C1 = curve(d), P = G("plain"), k = dark(f0) * 1.1;
      for (let i = 0; i < C1.length - 1; i++) {
        const [z0, y0] = C1[i], [z1, y1] = C1[i + 1], l = Math.hypot(z1 - z0, y1 - y0), ny = -(z1 - z0) / l, nz = (y1 - y0) / l, a2 = [x - 0.24, y0, CENTER.z + z0], b2 = [x + 0.24, y0, CENTER.z + z0], c2 = [x + 0.24, y1, CENTER.z + z1], d2 = [x - 0.24, y1, CENTER.z + z1];
        P.quad(a2, b2, c2, d2, [0, ny, nz], LIGHT, { k: [k, k, k, k] });
        for (const s of [-1, 1]) { const [w0z, w0y] = C0[i], [w1z, w1y] = C0[i + 1]; P.quad([x + s * 0.24, y0, CENTER.z + z0], [x + s * 0.24, y1, CENTER.z + z1], [x + s * 0.24, w1y, CENTER.z + w1z], [x + s * 0.24, w0y, CENTER.z + w0z], [s, 0, 0], LIGHT, { k: [k, k, k, k] }); }
      }
      for (const s of [-1, 1]) brass.push([x, 1.95, CENTER.z + s * (GATE - 0.36), 0.72]), flames.push([x, 2.03, CENTER.z + s * (GATE - 0.36), 0.42]);
    }
    // on the sand: marble half columns, a lintel, the bronze grille drawn up in its slot
    set(pose(CENTER.x + side * (SAND.a - 0.02), 0, CENTER.z, side > 0 ? -Math.PI / 2 : Math.PI / 2), (M2) => {
      const P = M2("marble"), w = GATE;
      for (const s of [-1, 1]) {
        P.block(s * (w + 0.55), 0, -0.1, 1.16, TUNNEL_H - 0.02, 0.5, MARBLE, { r: 0.02 });
        const c = mesher(), g = (column(c, "corinthian", TUNNEL_H - 0.45, 0.27, { color: MARBLE, shaft: "#7d9c86", low: phone }), c.geo().translate(s * (w + 0.55), 0.42, 0.16));
        P.take(g, null), P.block(s * (w + 0.55), 0, 0.2, 0.86, 0.42, 0.86, MARBLE, { r: 0.025 }), g.dispose();
      }
      P.sweep(entablature(TUNNEL_H - 0.04, TOP - TUNNEL_H + 0.16, 0.42).map(([o, y, f]) => [o + 0.42, y, f]), [[-w - 1.24, 0], [w + 1.24, 1]].map(([x, u]) => ({ at: (o, y) => [x, y, o], n: [0, 1], u: u * (2 * w + 2.5) })), { color: MARBLE });
      for (const s of [-1, 1]) P.block(s * (w + 1.2), TUNNEL_H - 0.04, 0.1, 0.12, TOP - TUNNEL_H + 0.14, 0.72, MARBLE, { r: 0.015, bottom: true });
      P.block(0, TUNNEL_H - 0.03, 0.1, w * 2, 0.05, 0.8, MARBLE, { r: 0.01, bottom: true });
      const B = M2("bronze"), y = 2.86;
      for (let i = -8; i <= 8; i++) { const x = (i / 8.4) * w, top = TUNNEL_H - R + Math.sqrt(R * R - x * x); if (top - 0.02 > y + 0.16) B.lathe(x, y, -0.62, [[0.026, top - y], [0.026, 0.14], [0.05, 0.12], [0, 0]], { seg: 8, color: "#6b5230" }); }
      B.block(0, 3.06, -0.62, w * 1.5, 0.07, 0.06, "#6b5230", { r: 0.01, bottom: true });
      P.block(0, 0, -0.35, w * 2, 0.035, 0.8, MARBLE, { r: 0.012 });
    });
    yield;
    // on the plaza: four columns, the tall arch, the name over it, gold Sendlings on top
    set(pose(CENTER.x + side * (SAND.a + OUTER.off - 0.05), 0, CENTER.z, side > 0 ? Math.PI / 2 : -Math.PI / 2), (M2) => {
      const P = M2("plain"), W = M2("ashlar"), Q = M2("marble"), w = w0 + 0.12, r = GATE, s = new THREE.Shape(), H = 5.72, z = 0.3;
      s.moveTo(-w, 0), s.lineTo(-r, 0), s.lineTo(-r, 2.62), s.absarc(0, 2.62, r, Math.PI, 0, true), s.lineTo(r, 0), s.lineTo(w, 0), s.lineTo(w, H + 0.1), s.lineTo(-w, H + 0.1), s.closePath();
      W.plate(s, z, STONE, { curve: 24, head: H });
      const A = mesher();
      arch(A, r, 2.62, { ring: 0.42, deep: 1.42, n: 21, color: LIGHT, inner: WARM, low: phone, dark: 0.7 });
      { const g = A.geo().translate(0, 0, z); P.take(g, null), g.dispose(); }
      for (const e of [-1, 1]) W.quad([e * w, 0, z], [e * w, 0, -0.6], [e * w, H, -0.6], [e * w, H, z], [e, 0, 0], STONE, { y: [0, 0, H, H] });
      // the wall over the tunnel's mouth, a shield on it
      const L = new THREE.Shape(), zb = -1.1;
      L.moveTo(-r, sp), L.lineTo(-r, 2.7), L.absarc(0, 2.62, r, Math.PI - 0.03, 0.03, true), L.lineTo(r, sp);
      for (let i = 13; i > 0; i--) L.lineTo(C0[i + 1][0], C0[i + 1][1]);
      L.closePath(), W.plate(L, zb, WARM, { curve: 20 });
      { const d = mesher(); d.lathe(0, 0, 0, [[0, 0.16, 0], [0.5, 0.13, 1], [0.66, 0.08, 1], [0.7, 0.11], [0.82, 0.09, 1], [0.86, 0]], { seg: 40, color: "#c39a4c" }); const g = d.geo().rotateX(Math.PI / 2).translate(0, 4.3, zb); M2("gold").take(g, null), g.dispose(); }
      for (const x of [-4.62, -3.3, 3.3, 4.62]) {
        P.block(x, 0, 0.72, 1.04, 0.16, 1.04, LIGHT, { r: 0.02 }), P.block(x, 0.16, 0.72, 0.92, 0.74, 0.92, LIGHT, { r: 0.02 }), P.block(x, 0.9, 0.72, 1.04, 0.14, 1.04, LIGHT, { r: 0.02, bottom: true });
        const c = mesher(), g = (column(c, "corinthian", H - 1.04, 0.33, { color: MARBLE, shaft: "#b98a63", half: false, low: phone }), c.geo().translate(x, 1.04, 0.72));
        Q.take(g, null), g.dispose();
      }
      const e0 = H, eh = 2.35, prof = [[-0.4, e0 + eh], [1.72, e0 + eh - 0.03], [1.75, e0 + eh - 0.06, 2], [1.75, e0 + eh - 0.16], [1.68, e0 + eh - 0.22, 1], [1.5, e0 + eh - 0.3, 1], [1.46, e0 + eh - 0.42], [1.24, e0 + eh - 0.46], [1.24, e0 + 0.72], [1.32, e0 + 0.68], [1.32, e0 + 0.58, 2], [1.24, e0 + 0.55], [1.24, e0 + 0.3], [1.19, e0 + 0.28], [1.19, e0], [0.2, e0]];
      P.sweep(prof, [[-w - 0.25, 0], [w + 0.25, 1]].map(([x, u]) => ({ at: (o, y) => [x, y, o], n: [0, 1], u: u * w * 2 })), { color: LIGHT });
      for (const e of [-1, 1]) P.sweep(prof.map(([o, y, f]) => [o, y, f]), [[-0.4, 0], [1, 1]].map(([zz, u]) => ({ at: (o, y) => [e * (w + 0.25), y, zz < 0 ? -0.4 : o], n: [e, 0], u })), { color: LIGHT }), P.quad([e * (w + 0.25), e0, -0.4], [e * (w + 0.25), e0, 1.24], [e * (w + 0.25), e0 + eh - 0.1, 1.5], [e * (w + 0.25), e0 + eh - 0.1, -0.4], [e, 0, 0], LIGHT);
    });
    for (const e of [-1, 1]) brass.push([CENTER.x + side * (SAND.a + OUTER.off + 3.2), 1.9, CENTER.z + e * 4.0, 1]), flames.push([CENTER.x + side * (SAND.a + OUTER.off + 3.2), 2.02, CENTER.z + e * 4.0, 1]);
    // the name, cast in bronze: three thin layers give the letters their edge
    const face = keep(letters("SEND COLOSSEUM"));
    for (const [d, c] of [[0.01, "#6d5023"], [0.022, "#8a6a30"], [0.034, "#f0cb6a"]]) {
      const N = add(new THREE.Mesh(keep(new THREE.PlaneGeometry(9.4, 0.88)), keep(new THREE.MeshStandardMaterial({ map: face, color: c, alphaTest: 0.5, metalness: 0.9, roughness: 0.32, emissive: "#ffb347", emissiveMap: face, emissiveIntensity: d > 0.03 ? 0.1 + 0.5 * night : 0 }))), { to: front, cast: false });
      N.position.set(CENTER.x + side * (SAND.a + OUTER.off - 0.05 + 1.24 + d), 5.72 + 1.27, CENTER.z), (N.rotation.y = (side * Math.PI) / 2);
    }
  }

  yield;
  // --- the two boxes: columns, a beam round, a crystal vault on gilt ribs, curtains, a gilt chair for whoever sends the most ---
  const boxes = [-Math.PI / 2, Math.PI / 2], cloths = [];
  for (const [k, th] of boxes.entries()) {
    yield;
    const at = facing(th, 0, PODIUM.h, false).clone(), inv = at.clone().invert(), P0 = new THREE.Vector3();
    set(at, (M) => {
      const Q = M("marble"), g8 = M("gold");
      for (const u of [-1, -0.33, 0.33, 1]) for (const off of [0.9, 5.4]) {
        const p = E(th + u * 0.09, off), l = P0.set(p.x, PODIUM.h, p.z).applyMatrix4(inv), y = off > 2 ? 2 * TIERS.rise : 0, c = mesher(), g = (column(c, "corinthian", 4.4 - y, 0.2, { color: MARBLE, shaft: k ? "#c9b28a" : "#5d8a6b", half: false, low: phone }), c.geo().translate(l.x, y, l.z));
        Q.take(g, null), g.dispose();
      }
      const w = 2.95, d0 = 0.5, d1 = 5.85, y = 4.4, ent = entablature(y, 0.62, 0.3);
      // (the beam's four sides, mitred at the corners)
      const C = [[-w, d0], [w, d0], [w, d1], [-w, d1]], N = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      for (let i = 0; i < 4; i++) { const p = C[i], r = C[(i + 1) % 4], n = N[i], a = N[(i + 3) % 4], b = N[(i + 1) % 4], l = Math.hypot(r[0] - p[0], r[1] - p[1]); Q.sweep(ent, [[p, a, 0], [r, b, l]].map(([v, o2, u]) => ({ at: (o, yy) => [v[0] + (n[0] + o2[0]) * o, yy, v[1] + (n[1] + o2[1]) * o], n, u })), { color: MARBLE }); }
      Q.quad([-w, y, d0], [w, y, d0], [w, y, d1], [-w, y, d1], [0, -1, 0], MARBLE, { k: [0.7, 0.7, 0.7, 0.7] });
      const X = M("crystal"), n = 12, yv = y + 0.62, rv = w - 0.15, hv = 1.7, pt = (i, z) => { const t = Math.PI * (1 - i / n); return [Math.cos(t) * rv, yv + Math.sin(t) * hv, z]; };
      for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) { const z0 = d0 + 0.1 + (j / 4) * (d1 - d0 - 0.2), z1 = d0 + 0.1 + ((j + 1) / 4) * (d1 - d0 - 0.2), t = Math.PI * (1 - (i + 0.5) / n); X.quad(pt(i, z0), pt(i + 1, z0), pt(i + 1, z1), pt(i, z1), [Math.cos(t), Math.sin(t), 0], "#eef3ff"); }
      for (let j = 0; j <= 4; j++) { const z = d0 + 0.1 + (j / 4) * (d1 - d0 - 0.2); g8.take(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n + 1 }, (_, i) => new THREE.Vector3(...pt(i, z)))), 24, 0.045, 6), GOLD); if (j === 0 || j === 4) for (let i = 2; i < n; i += 2) { const a = pt(i, z); g8.take(new THREE.CylinderGeometry(0.02, 0.02, a[1] - yv, 6).translate(a[0], (a[1] + yv) / 2, z), GOLD); } }
      for (let i = 0; i <= n; i += 3) { const a = pt(i, 0); g8.take(new THREE.CylinderGeometry(0.03, 0.03, d1 - d0 - 0.2, 6).rotateX(Math.PI / 2).translate(a[0], a[1], (d0 + d1) / 2), GOLD); }
      for (const z of [d0 + 0.1, d1 - 0.1]) g8.lathe(0, yv + hv, z, [[0, 0.72], [0.03, 0.5, 1], [0.12, 0.34, 1], [0.13, 0.26, 1], [0.05, 0.14, 1], [0.1, 0.08], [0.1, 0]], { seg: 12, color: GOLD });
      // the chair on its step
      Q.block(0, 0, 3.2, 1.7, 0.18, 1.3, MARBLE, { r: 0.02 }), g8.block(0, 0.18, 3.3, 0.92, 0.42, 0.72, GOLD, { r: 0.05 }), M("iron").block(0, 0.6, 3.27, 0.78, 0.1, 0.62, k ? "#1f2a24" : "#3f8a35", { r: 0.045 }), g8.block(0, 0.6, 3.62, 0.92, 1.15, 0.14, GOLD, { r: 0.05 }), M("iron").block(0, 0.78, 3.55, 0.68, 0.84, 0.07, k ? "#1f2a24" : "#3f8a35", { r: 0.03 });
      for (const s of [-1, 1]) g8.block(s * 0.44, 0.82, 3.25, 0.1, 0.08, 0.66, GOLD, { r: 0.03, bottom: true }), g8.lathe(s * 0.44, 0.6, 2.96, [[0.045, 0.24], [0.03, 0.12, 1], [0.05, 0]], { seg: 10, color: GOLD }), g8.lathe(s * 0.42, 1.75, 3.62, [[0, 0.2], [0.07, 0.12, 1], [0.04, 0.03, 1], [0.06, 0]], { seg: 10, color: GOLD });
    });
    // its curtains, gathered at the corner columns, and the swags along the beam
    const L = [new THREE.Color(k ? "#f4efe2" : "#7fc52a"), new THREE.Color(k ? "#c9a24a" : "#f3ead6")], pos = [], cl = [], fl = [], ix = [];
    const strip = (nu, nv, f, color) => { const b = pos.length / 3; for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) { const [p, sway] = f(u / nu, v / nv), w = P0.set(...p).applyMatrix4(at); pos.push(w.x, w.y, w.z), fl.push(sway * 0.4, 0, sway); const c = color(u / nu, v / nv); cl.push(c.r, c.g, c.b); } for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const i = b + v * (nu + 1) + u; ix.push(i, i + 1, i + nu + 2, i, i + nu + 2, i + nu + 1); } };
    for (const s of [-1, 1]) for (const z of [0.86, 5.4]) strip(18, 14, (u, v) => { const tie = 0.32 + 0.68 * Math.abs(v - 0.6) ** 1.1 * 1.7, x = (u - 0.5) * 0.95 * Math.min(1, tie); return [[s * (2.42 + (v - 0.6) * (v < 0.6 ? 0.25 : 0.05)) + x * 1.0, 4.38 - v * 4.3 * (z > 2 ? 0.76 : 1), z + (z > 2 ? -0.2 : 0.2) + 0.06 * Math.sin(u * 28) * (0.4 + v)], 0.05 * v]; }, (u, v) => (v > 0.95 || (v > 0.58 && v < 0.63) ? L[1] : L[0]));
    for (let j = 0; j < 3; j++) strip(16, 6, (u, v) => { const x = -2.85 + (j + u) * 1.9, dip = Math.sin(Math.PI * u); return [[x, 4.36 - v * (0.18 + 0.52 * dip), 0.28 - 0.05 * Math.sin(v * 16) * (0.3 + dip)], 0.03 * v]; }, (u, v) => (v > 0.9 ? L[1] : L[0]));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(cl, 3)), g.setAttribute("aFlap", new THREE.Float32BufferAttribute(fl, 3)), g.setIndex(ix), g.computeVertexNormals(), cloths.push(keep(g));
  }
  const sail = keep(sailcloth({ sun, low: phone }));
  for (const g of cloths) add(new THREE.Mesh(g, sail));

  yield;
  // --- the velarium: masts on the wall, ropes down to a ring over the sand, a sail in each gap ---
  const mastY = OUTER.h + 6.4, innerOff = 8.4, innerY = UPPER_Y + 6.9, OM = OUTER.off - 0.6;
  {
    const run = (th, f) => { const e = E(th, OM + (innerOff - OM) * f); return [e.x, mastY - 0.5 + (innerY - mastY + 0.5) * f - Math.sin(f * Math.PI) * 1.25, e.z]; };
    const pos = [], cl = [], fl = [], ix = [], c = new THREE.Color(), nu = phone ? 4 : 8, nv = phone ? 6 : 14, tone = [PAL.lime, CREAM, "#ffffff", CREAM];
    for (let i = 0; i < BAYS; i++) {
      const t0 = bayTh[i], t1 = bayTh[i + 1], b = pos.length / 3;
      for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) {
        const s = 0.035 + 0.93 * (u / nu), f = 0.03 + 0.95 * (v / nv), p = run(t0 + (t1 - t0) * s, f), belly = Math.sin(s * Math.PI) * (0.25 + 0.45 * Math.sin(f * Math.PI));
        pos.push(p[0], p[1] - belly - 0.06, p[2]), fl.push(0, 0.17 * Math.sin(s * Math.PI) * (0.35 + 0.65 * f), 0);
        const hem = v === 0 || v === nv, k = hem ? 0.72 : 0.94 + 0.08 * ((v + i) % 2);
        c.set(hem ? "#c99b34" : tone[i % 4]), cl.push(c.r * k, c.g * k, c.b * k);
      }
      for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const j = b + v * (nu + 1) + u; ix.push(j, j + 1, j + nu + 2, j, j + nu + 2, j + nu + 1); }
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(cl, 3)), g.setAttribute("aFlap", new THREE.Float32BufferAttribute(fl, 3)), g.setIndex(ix), g.computeVertexNormals();
    { const N = g.attributes.normal; if (N.getY(0) < 0) for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; g.setIndex(ix), g.computeVertexNormals(); }
    add(new THREE.Mesh(g, sail), {}).name = "co-velarium";
    const R = G("wood"), tube = (pts, r, n, closed = false) => { const t = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), n, r, phone ? 4 : 6, closed); R.take(t, "#a88b5e"), t.dispose(); };
    for (let i = 0; i < BAYS; i++) tube(Array.from({ length: 7 }, (_, j) => run(bayTh[i], j / 6)), 0.035, phone ? 6 : 12);
    tube(Array.from({ length: 96 }, (_, i) => run((i / 96) * TAU, 1)), 0.075, phone ? 96 : 220, true);
    const W = mesher(), B = mesher(), X = mesher(), at = bays.map((b) => edgeM(b, OUTER.h, OM));
    W.lathe(0, 0, 0, [[0.1, 6.4], [0.13, 3, 1], [0.16, 0]], { seg: 10, color: "#8d6a43" });
    for (const y of [0.05, 2.1, 4.4]) B.lathe(0, y, 0, [[0.15, 0.2], [0.2, 0.18, 1], [0.2, 0.03, 1], [0.15, 0]], { seg: 12, color: GOLD });
    B.lathe(0, 6.36, 0, [[0.05, 0.34], [0.17, 0.27, 1], [0.21, 0.16, 1], [0.15, 0.05, 1], [0.11, 0]], { seg: 14, color: GOLD });
    X.lathe(0, 6.68, 0, [[0, 0.95], [0.13, 0.34], [0, 0]], { seg: 6, color: "#eef3ff" });
    many(W.geo(), MAT.wood, at), many(B.geo(), MAT.gold, at, { cast: false }), many(X.geo(), MAT.crystal, at, { cast: false });
  }

  yield;
  // --- banners round the podium and down the attic; pennants on the masts ---
  {
    const flap = (w, h, nu, nv, across) => { const g = keep(new THREE.PlaneGeometry(w, h, nu, nv).translate(across ? w / 2 : 0, across ? 0 : -h / 2, 0)), p = g.attributes.position, F = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = across ? p.getX(i) / w : -p.getY(i) / h; F[i * 3 + 2] = (across ? 0.24 : 0.05) * k * h * (across ? 1 : 0.6); } g.setAttribute("aFlap", new THREE.BufferAttribute(F, 3)); return g; };
    const pics = [["#7cc22a", "#14321d"], ["#f5f0e2", "#1f5a34"]].map(([c, i]) => keep(sailcloth({ sun, map: keep(bannerPicture(c, i)), name: "banner", low: phone })));
    const rod = mesher(), rods = [];
    rod.take(new THREE.CylinderGeometry(0.028, 0.028, 1.44, 8).rotateZ(Math.PI / 2), GOLD);
    for (const s of [-1, 1]) rod.take(new THREE.SphereGeometry(0.055, 10, 8).translate(s * 0.74, 0, 0), GOLD);
    banners.forEach((l, k) => { many(flap(1.24, 2.42, 6, 10), pics[k], l), rods.push(...l); });
    many(rod.geo(), MAT.gold, rods, { cast: false });
    const long = [[], []];
    for (const b of bays) if (b.i % 8 === 4) long[(b.i >> 3) % 2].push(bayM(b, OUTER.h - 1.1).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.75)));
    long.forEach((l, k) => many(flap(2.6, 8.2, 5, 14), pics[k], l, { to: front, cast: false }));
    const pen = [[], []];
    for (const b of bays) if (b.i % 4 === 0) { const e = E(bayTh[b.i], OM); pen[(b.i >> 2) % 2].push(pose(e.x, OUTER.h + 7.1, e.z, 0.7).clone()); }
    const cloth = ["#8fdc2c", "#ffffff"].map((c) => keep(sailcloth({ sun, map: keep(picture(128, 64, (g) => { g.beginPath(), g.moveTo(0, 0), g.lineTo(128, 32), g.lineTo(0, 64), (g.fillStyle = c), g.fill(); })), name: "pennant", low: phone })));
    pen.forEach((l, k) => many(flap(2.6, 1.0, 10, 2, true), cloth[k], l, { cast: false }));
    const pole = mesher();
    pole.lathe(0, 0, 0, [[0.03, 1.1], [0.03, 0]], { seg: 6, color: GOLD });
    many(pole.geo(), MAT.gold, pen.flat().map((m) => m.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.6, 0))), { cast: false });
  }

  yield;
  // --- light: a line of lime under the podium's cornice, a white one along the top, braziers on the parapet, lamps in the walks ---
  const railGeo = (off, y, r) => keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 200 }, (_, i) => { const e = E((i / 200) * TAU, off); return new THREE.Vector3(e.x, y, e.z); }), true), 400, r, 5, true));
  add(new THREE.Mesh(railGeo(-0.07, 3.24, 0.022), neon(PAL.lime, 1.6 + 1.4 * night)), { cast: false, receive: false });
  add(new THREE.Mesh(railGeo(OUTER.off + 0.6, OUTER.h + 0.03, 0.05), neon(PAL.lime, 1.4 + 1.4 * night)), { to: front, cast: false, receive: false });
  for (let i = 0; i < 24; i++) { const th = ((i + 0.5) / 24) * TAU + 0.02; if (inGate(th, 0, 1.9) || boxes.some((b) => Math.abs(Math.atan2(Math.sin(th - b), Math.cos(th - b))) < 0.15)) continue; const e = E(th, 0.16); brass.push([e.x, TOP, e.z, 0.7]), flames.push([e.x, TOP + 0.5, e.z, 0.78]); }
  {
    const b = mesher();
    // (a bronze bowl on three lion legs)
    b.lathe(0, 0.42, 0, [[0.3, 0.3], [0.36, 0.28], [0.36, 0.23, 1], [0.3, 0.12, 1], [0.12, 0.02, 1], [0, 0]], { seg: phone ? 10 : 22, color: "#9c7434" }), b.lathe(0, 0.42, 0, [[0.0, 0.2], [0.28, 0.24]].reverse(), { seg: 16, color: "#2a1a0e" });
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU, c = Math.cos(a), s = Math.sin(a); b.take(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.26, 0.62], [0.2, 0.42], [0.13, 0.22], [0.24, 0.03]].map(([r, y]) => new THREE.Vector3(c * r, y, s * r))), 10, 0.028, 6), "#9c7434"); }
    const g = b.geo().translate(0, 0, 0);
    many(g, MAT.gold, brass.map(([x, y, z, s]) => pose(x, y < 2.5 ? y - 0.62 * s : y, z, 0, s).clone()), { cast: false });
    const F = fires(flames);
    root.add(F), keep(F.geometry), keep(F.material);
  }
  {
    const g = new THREE.SphereGeometry(0.11, 10, 8), lamp = neon("#ffc27a", 0.9 + 2.2 * night), list = [];
    for (const b of bays) list.push([bayM(b, UPPER_Y + 3.9).multiply(new THREE.Matrix4().makeTranslation(0, 0, -4.4)), bowl]);
    many(g, lamp, list.map((o) => o[0]), { to: bowl, cast: false, receive: false });
    many(new THREE.SphereGeometry(0.13, 10, 8), lamp, bays.flatMap((b) => [bayM(b, 4.9), bayM(b, 11.6), bayM(b, 18.2)].map((m) => m.multiply(new THREE.Matrix4().makeTranslation(0, 0, -2.6)))), { to: front, cast: false, receive: false });
  }
  const lights = [];
  for (let i = 0; i < (phone ? 2 : 4); i++) { const e = E((i / (phone ? 2 : 4)) * TAU + Math.PI / 4, 0.2), l = new THREE.PointLight("#ffb46a", 0, 70, 1.4); l.position.set(e.x, TOP + 1.6, e.z), root.add(l), lights.push(l); }

  yield;
  // --- the hypogeum's trapdoors: oak and iron, a line of light at their edge, a column of it when one lifts a fighter ---
  const PADS = allPads(), beamMat = keep(new THREE.ShaderMaterial({
    name: "co-beam", uniforms: { uT: CLOCK, uK: { value: 0 }, uC: { value: new THREE.Color(PAL.lime) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uT, uK; uniform vec3 uC; varying vec2 vU; void main() { float f = pow(1.0 - vU.y, 1.6), s = 0.55 + 0.45 * sin(vU.x * 62.8 + uT * 1.7) * sin(vU.x * 25.1 - uT * 2.3), r = (1.0 - smoothstep(0.0, 0.06, abs(fract(vU.y * 2.5 - uT * 0.55) - 0.5) - 0.02)); gl_FragColor = vec4(uC * (f * s * 0.75 + r * f * 0.5) * uK, 1.0); }",
  }));
  {
    const W = mesher(), I = mesher(), at = PADS.map(([x, z], i) => pose(x, 0.012, z, ((i % 3) - 1) * 0.02).clone());
    for (let i = 0; i < 7; i++) W.block((i - 3) * 0.262, 0, 0, 0.252, 0.05, 1.84, ["#a07c50", "#94704a", "#aa865a"][i % 3], { r: 0.012 });
    for (const z of [-0.6, 0.6]) I.block(0, 0.046, z, 1.84, 0.014, 0.085, "#8a7046", { r: 0.006 });
    for (const [x, z, w, d] of [[0, 0.965, 2.02, 0.07], [0, -0.965, 2.02, 0.07], [0.965, 0, 0.07, 1.84], [-0.965, 0, 0.07, 1.84]]) I.block(x, 0, z, w, 0.045, d, "#8a7046", { r: 0.012 });
    I.take(new THREE.TorusGeometry(0.11, 0.018, 6, 18).rotateX(Math.PI / 2).translate(0, 0.07, 0.3), "#8b6a38");
    many(W.geo(), MAT.wood, at, { cast: false }), many(I.geo(), MAT.iron, at, { cast: false });
    const L = mesher();
    for (const [x, z, w, d] of [[0, 0.925, 1.86, 0.018], [0, -0.925, 1.86, 0.018], [0.925, 0, 0.018, 1.86], [-0.925, 0, 0.018, 1.86]]) L.block(x, 0.035, z, w, 0.02, d, "#fff", { r: 0.002 });
    many(L.geo(), neon(PAL.lime, 0.55), at, { cast: false, receive: false });
  }
  const beams = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0)), beamMat, 8);
  (beams.count = 0), (beams.renderOrder = 4), root.add(beams);

  yield;
  // --- the statues: marble Sendlings in the upper arches, gold over the gates; the Colossus on the plaza ---
  const poses = ["stand", "cheer", "wave"], spots = [[], [], []];
  for (const b of bays) for (const [k, st] of STOREYS.entries()) if (k > 0) spots[(b.i * 5 + k) % 3].push(bayM(b, st.y0 + 0.5).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.62)).multiply(new THREE.Matrix4().makeScale(2.25 / b.sx, 2.25, 2.25)));
  poses.forEach((p, k) => folkBake(p, "crowd", false).then((b) => { if (b && root.parent) round(statueOf(b), MAT.marble, spots[k], { to: front, cast: false }); }));
  const CX = CENTER.x - SAND.a - OUTER.off - 22, CZ = CENTER.z + 18;
  colossusGeometry().then((geo) => {
    if (!geo || !root.parent) return geo?.dispose();
    const c = add(new THREE.Mesh(keep(geo), MAT.gold));
    c.position.set(CX, 4, CZ), (c.rotation.y = -Math.PI / 2 + 0.5), c.scale.setScalar(12), (c.name = "colossus");
    const guards = [], over = [];
    for (const side of [1, -1]) {
      for (const w of [-1, 1]) guards.push(pose(CENTER.x + side * (SAND.a + 0.12), TOP + 0.12, CENTER.z + w * (GATE + 0.55), side > 0 ? -Math.PI / 2 : Math.PI / 2, 1.7).clone());
      for (const [z, s] of [[-3.9, 1.9], [0, 2.7], [3.9, 1.9]]) over.push(pose(CENTER.x + side * (SAND.a + OUTER.off + 0.75), 8.06, CENTER.z + z, side > 0 ? Math.PI / 2 : -Math.PI / 2, s).clone());
    }
    many(geo, MAT.gold, guards), many(geo.clone(), MAT.gold, over, { to: front });
  });
  set(pose(CX, 0, CZ, 0.5), (M) => {
    const P = M("marble"), W = 4.2, box = (w, y, h, r = 0.03) => P.block(0, y, 0, w * 2, h, w * 2, MARBLE, { r });
    box(W, 0, 0.3), box(W - 0.2, 0.3, 0.26), box(W - 0.42, 0.56, 0.22), box(3.3, 0.78, 2.5, 0.02), box(3.52, 3.28, 0.14), box(3.76, 3.42, 0.2), box(3.6, 3.62, 0.38);
    for (let k = 0; k < 4; k++) { const c = Math.cos((k * Math.PI) / 2), s = Math.sin((k * Math.PI) / 2), T3 = (x, y, z) => [x * c + z * s, y, -x * s + z * c]; M("gold").quad(T3(-2.6, 1.12, 3.32), T3(2.6, 1.12, 3.32), T3(2.6, 2.94, 3.32), T3(-2.6, 2.94, 3.32), [s, 0, c], "#a9803a"); for (const [x, y, w, h] of [[0, 1.02, 5.5, 0.12], [0, 2.92, 5.5, 0.12]]) { const p = T3(x, y, 3.34); P.block(p[0], y, p[2], w, h, 0.1, MARBLE, { ry: (k * Math.PI) / 2, r: 0.02, bottom: true }); } }
  });
  {
    const tex = keep(letters("SEND IT", 1024, 256)), mat = keep(new THREE.MeshStandardMaterial({ map: tex, color: "#ffe2a0", alphaTest: 0.5, metalness: 0.85, roughness: 0.28 }));
    for (let k = 0; k < 4; k++) { const a = 0.5 + (k * Math.PI) / 2, p = add(new THREE.Mesh(keep(new THREE.PlaneGeometry(4.2, 1.05)), mat), { cast: false }); p.position.set(CX + Math.sin(a) * 3.345, 2.03, CZ + Math.cos(a) * 3.345), (p.rotation.y = a); }
  }

  yield;
  // --- the crowd: a fan in many of the seats, and their noise ---
  const rows = [];
  for (let k = 0; k < TIERS.n; k++) rows.push({ off: TIERS.first + (k + 0.5) * TIERS.depth, y: PODIUM.h + (k + 1) * TIERS.rise, near: k < 2 });
  for (let k = 0; k < UPPER.n; k++) rows.push({ off: LOWER_TOP + 0.4 + (k + 0.5) * UPPER.depth, y: BALTEUS_Y + (k + 1) * UPPER.rise });
  const turnOf = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  let seed = 4242;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), places = [];
  for (const r of rows) {
    yield;
    const L = ring(+(Math.round(r.off * 1000) / 1000).toFixed(3)), len = L.at(-1).u, n = Math.floor(len / 0.74);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n) * len;
      while (L[j + 1].u < u) j++;
      const th = L[j].th + ((L[j + 1].th - L[j].th) * (u - L[j].u)) / (L[j + 1].u - L[j].u), e = E(th, r.off), R = Math.hypot(e.x - CENTER.x, e.z - CENTER.z);
      let ok = !boxes.some((b) => turnOf(th, b) < 0.15 && r.off < TIERS.first + 2.4);
      for (let k = 0; ok && k < AISLES; k++) if (turnOf(th, aisleAt(k)) * R < 1.0 || (r.off > DOOR.o0 - 1.1 && r.off < DOOR.o1 && turnOf(th, doorAt(k)) * R < DOOR.w / 2 + 0.35)) ok = false;
      if (ok) places.push([e.x, r.y, e.z, r.near]);
    }
  }
  yield;
  const want = Math.min(places.length, phone ? 1300 : 3300);
  for (let i = places.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [places[i], places[j]] = [places[j], places[i]]; }
  // (in blocks round the ring, each standing or cheering, near rows in finer detail: only the blocks in view are drawn)
  const BLOCKS = phone ? 3 : 7, fans = new Map(), seats = new Map(), stands = new THREE.Group(), blocks = [];
  root.add(stands);
  const palette = [PAL.lime, PAL.white, PAL.cyan, PAL.gold, "#f6f2ff", PAL.orange, PAL.lime, PAL.white, "#2f8f4a", "#e8f5d0"], poleSpots = [];
  for (let i = 0; i < want; i++) {
    const s = places[i], cheer = rnd() < 0.33 ? 1 : 0, k = `${cheer}|${s[3] && !phone ? "crowd" : "far"}|${Math.floor(((Math.atan2((s[2] - CENTER.z) / SAND.b, (s[0] - CENTER.x) / SAND.a) / TAU + 1) % 1) * BLOCKS)}`;
    (seats.get(k) ?? seats.set(k, []).get(k)).push([s[0] + (rnd() - 0.5) * 0.15, s[1], s[2] + (rnd() - 0.5) * 0.15, Math.atan2(CENTER.x - s[0], CENTER.z - s[2]) + (rnd() - 0.5) * 0.5, 0.58 + 0.09 * rnd(), fanColors(palette[Math.floor(rnd() * palette.length)], i)]);
    if (i % (phone ? 90 : 55) === 7) poleSpots.push([s, rnd()]);
  }
  const beside = createNeighbors(stands, { low: phone || tier < 3, phone }), from = new Map(); // (up among them: the ones beside you, finer)
  for (const [k, l] of seats) {
    yield;
    const [cheer, detail, b] = k.split("|"), at = E(((Number(b) + 0.5) / BLOCKS) * TAU, TIERS.first);
    for (const d of detail === "far" ? ["far"] : ["crowd", "far"]) { // (the near rows: both, the finer one while you're close)
      const f = createFolk({ cap: l.length, pose: cheer === "1" ? "cheer" : "stand", detail: d, bob: 0.12, name: "colosseum-crowd" });
      l.forEach(([x, y, z, a, s, c], j) => (f.put(j, x, y, z, a, s), f.colors(j, c))), (f.count = l.length), f.flush(true), stands.add(f.group), fans.set(`${k}|${d}`, f);
      l.forEach((p, j) => (from.get(p) ?? from.set(p, []).get(p)).push([f, j]));
      if (detail !== "far") blocks.push({ g: f.group, at, fine: d === "crowd" });
    }
    for (const p of l) beside.fan(p, cheer === "1", from.get(p));
  }
  yield;
  { // flags waved over their heads
    const g = keep(new THREE.PlaneGeometry(1.5, 0.95, 10, 3).translate(0.75, 1.95, 0)), p = g.attributes.position, F = new Float32Array(p.count * 3), pole = mesher(), lists = [[], []];
    for (let i = 0; i < p.count; i++) F[i * 3 + 2] = 0.2 * (p.getX(i) / 1.5);
    g.setAttribute("aFlap", new THREE.BufferAttribute(F, 3)), pole.lathe(0, 0.2, 0, [[0.018, 2.25], [0.022, 0]], { seg: 6, color: "#b08a55" });
    const flag = (bg, fg) => picture(256, 160, (c, done) => { const paint = (img) => { (c.fillStyle = bg), c.fillRect(0, 0, 256, 160), (c.fillStyle = fg), c.fillRect(0, 0, 256, 14), c.fillRect(0, 146, 256, 14); if (img) c.drawImage(img, 76, 28, 104, 104); done(); }; paint(null), withMark(paint); });
    poleSpots.forEach(([s, r], i) => lists[i % 2].push(pose(s[0], s[1], s[2], r * TAU, 0.9 + 0.3 * r).clone()));
    lists.forEach((l, k) => many(k ? g.clone() : g, keep(sailcloth({ sun, map: keep(k ? flag("#fbf8ee", "#3f9a3a") : flag("#8fdc2c", "#17412a")), name: "flag", low: phone })), l, { to: stands, cast: false }));
    many(pole.geo(), MAT.wood, lists.flat(), { to: stands, cast: false });
  }
  const beds = [0, 1, 2, 3].map((k) => { const e = E((k / 4) * TAU + Math.PI / 4, 8); return bed("crowd", { at: { x: e.x, y: 9, z: e.z }, ref: 22, range: 160 }); });

  // dust in the sun over the sand
  const nM = phone ? 90 : 260, mp = new Float32Array(nM * 3), motes = new THREE.Points(keep(new THREE.BufferGeometry()), keep(new THREE.ShaderMaterial({
    name: "co-motes", uniforms: { uT: CLOCK, uC: { value: new THREE.Color(sun.color).multiplyScalar(night ? 0.25 : 0.8) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "uniform float uT; varying float vA; void main() { vec3 p = position; float k = fract(position.x * 3.7); p += vec3(sin(uT * 0.21 + k * 40.0) * 1.3, mod(uT * (0.05 + 0.06 * k) + k * 9.0, 9.0) - 1.0, cos(uT * 0.17 + k * 60.0) * 1.3); vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; vA = smoothstep(0.4, 2.0, -v.z) * (1.0 - smoothstep(12.0, 30.0, -v.z)) * smoothstep(0.0, 0.8, p.y) * (0.5 + 0.5 * sin(uT * (0.6 + k) + k * 30.0)); gl_PointSize = clamp(24.0 * (0.5 + k) / -v.z, 1.0, 7.0); }",
    fragmentShader: "uniform vec3 uC; varying float vA; void main() { gl_FragColor = vec4(uC * vA * 0.5 * (1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5))), 1.0); }",
  })));
  for (let i = 0; i < nM; i++) { const a = rnd() * TAU, r = Math.sqrt(rnd()); mp.set([CENTER.x + Math.cos(a) * r * SAND.a, rnd() * 0.5, CENTER.z + Math.sin(a) * r * SAND.b], i * 3); }
  motes.geometry.setAttribute("position", new THREE.BufferAttribute(mp, 3)), (motes.frustumCulled = false), (motes.renderOrder = 4), root.add(motes);

  // everything that was cut, a mesh a material
  for (const { name, to, M } of parts.values()) if (M.faces) { yield; const o = add(new THREE.Mesh(keep(M.geo()), MAT[name]), { to }); (o.name = `co-${name}`), (o.matrixAutoUpdate = false); if (name === "inside" || MAT[name].transparent) o.castShadow = false; if (MAT[name].transparent) o.renderOrder = 2; }

  const sees = { inside: true, out: true }, seating = root.children.find((o) => o.name === "co-seats") ?? new THREE.Group();
  let excite = 0.15, liftT = 0;
  return {
    root,
    pads: PADS,
    trail: T,
    /** What there is to see from where the camera is: { inside, out } (out: the plaza and beyond). */
    sees,
    /** Every frame: fire, cloth and dust move, the crowd bobs and murmurs, the lights follow the night (0 day … 1 night). */
    update(dt, t, dark = night, eye = null, me = null) {
      CLOCK.value = t % 4096;
      excite = Math.max(0.12, excite - dt * 0.18);
      for (const f of fans.values()) f.tick(t, 0.05 + excite * 0.4);
      beside.tick(t, 0.05 + excite * 0.4);
      if (eye) beside.update(dt, eye, me);
      for (const [i, l] of lights.entries()) l.intensity = dark * (phone ? 90 : 60) * (0.92 + 0.08 * Math.sin(t * 7 + i * 2));
      for (const b of beds) b.update(Math.min(1, excite * 1.2));
      T.update(t);
      if (eye) { // (inside: its front can't be seen; outside and low: nor can the gallery)
        const dx = (eye.x - CENTER.x) / (SAND.a + OUTER.off - 1.4), dz = (eye.z - CENTER.z) / (SAND.b + OUTER.off - 1.4), inside = dx * dx + dz * dz < 1 && eye.y < OUTER.h - 1;
        // through a tunnel: both its mouths in line with you
        const z = Math.abs(eye.z - CENTER.z), through = eye.y < 9 && [1, -1].some((s) => { const d = Math.max(0, s * (CENTER.x - eye.x) + SAND.a), o = Math.max(0, s * (eye.x - CENTER.x) - SAND.a - OUTER.off); return z < GATE + 0.6 + 0.17 * (inside ? d : o); });
        sees.inside = inside, (sees.out = !inside || through), (front.visible = !inside || (z < GATE && eye.y < TUNNEL_H)), (bowl.visible = inside || eye.y > OUTER.h - 6), (stands.visible = seating.visible = bowl.visible || through);
        for (const b of blocks) b.g.visible = Math.hypot(eye.x - b.at.x, eye.z - b.at.z) < 24 === b.fine;
        if (!inside) for (const { I, see } of arcs) I.visible = see.some(([x, z, nx, nz]) => (eye.x - x) * nx + (eye.z - z) * nz > -1);
      }
      if (beams.count) (liftT += dt), (beamMat.uniforms.uK.value = Math.min(1, liftT * 2) * (0.85 + 0.15 * Math.sin(liftT * 6)));
    },
    /** The crowd's noise and bobbing (0 calm … 1 a knockout). */
    cheer(k) {
      excite = Math.max(excite, k);
    },
    /** Columns of light over the trapdoors in use (the round's count), or none. */
    lift(list) {
      (beams.count = 0), (liftT = 0);
      for (const [x, z] of list ?? []) if (beams.count < 8) beams.setMatrixAt(beams.count++, pose(x, 0.05, z, 0, 1.0, 8, 1.0));
      (beams.instanceMatrix.needsUpdate = true), beams.computeBoundingSphere();
    },
    dispose() {
      for (const b of beds) b.stop?.();
      scene.remove(root);
      for (const d of disposables) d.dispose?.();
      for (const f of fans.values()) f.dispose();
      beside.dispose();
    },
  };
}
