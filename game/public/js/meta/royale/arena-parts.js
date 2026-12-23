// What Send Royale Arenas' maps share (arena-dress.js and arena-works.js dress each one with these): the walls' copings,
// posts as columns, street lamps, the Crystal Palace's touch, benches, trees, stalls and their goods, hedges.
import * as THREE from "three";
import { MATS } from "./arenas/kit.js";
import { isEdge, leaves, pick } from "./arena-fronts.js";
import { cxz, dresser, h1, surf, take } from "./poi-dress.js";

export const PI = Math.PI, TAU = PI * 2, LIME = "#c6f000", GREEN = "#137a35", INK = "#0c1a10", PEARL = "#f3f1ea", GOLD = "#e2b65a", STEEL = "#aab1b8", DARK = "#2a2f34", IRON = "#23282c";
export const dressed = (def) => ({ ...def, boxes: [...def.boxes], posts: [...def.posts], marks: { ...def.marks, cars: [...def.marks.cars], containers: [...def.marks.containers], openings: [...def.marks.openings] } });
/** The kit for one map: on a phone every small box is a plain one (a tenth of the corners). */
export function arenaKit(def, { phone = false } = {}) {
  const D = dresser(def, { phone });
  if (phone) D.box = (fin, color, at, size, o = {}) => D.put(fin, color, new THREE.BoxGeometry(...size), at, o.rot, o);
  return D;
}
export const box6 = (b) => b.slice(0, 6), is = (b, w, d, h, e = 0.06) => Math.abs(b[2] - b[0] - w) < e && Math.abs(b[3] - b[1] - d) < e && (h == null || Math.abs(b[5] - b[4] - h) < e);
/** Leaves out the map's edge walls (what stands there draws them). */
export const openEdge = (D) => { const edge = new Set(D.def.boxes.filter(isEdge(D.def))); D.skip({ box: (b) => edge.has(b) }); };
export const near = (b, x0, z0, x1, z1, e = 0.05) => Math.abs(b[0] - x0) < e && Math.abs(b[1] - z0) < e && Math.abs(b[2] - x1) < e && Math.abs(b[3] - z1) < e;
/** Draws some of the layout's boxes in another of the kit's surfaces (a wall drawn as roof tiles, say). */
export const recoat = (D, test, mat) => { const i = MATS.indexOf(mat); D.def.boxes.forEach((b, k, all) => test(b, MATS[b[6]]) && (all[k] = [...b.slice(0, 6), i, ...b.slice(7)])); };
/** Free-standing walls: a coping of stone along the top. */
export const coping = (D, test, color = "#cbbd9f", { h = 0.14, over = 0.07 } = {}) => { for (const b of D.def.boxes) if (test(b, MATS[b[6]])) { const [x, z, w, d] = cxz(b), ax = w > d, L = ax ? w : d, n = Math.max(1, Math.round(L / 0.9)); for (let i = 0; i < n; i++) { const t = -L / 2 + ((i + 0.5) * L) / n, c = new THREE.Color(color).multiplyScalar(0.88 + 0.2 * h1(i, b[0] * 3 + b[1])); D.box("stone", c, [x + (ax ? t : 0), b[5] + h / 2 - 0.02, z + (ax ? 0 : t)], ax ? [L / n - 0.015, h, d + over * 2] : [w + over * 2, h, L / n - 0.015], { r: 0.03 }); } } };
export const at2 = (D, x0, z0, x1, z1) => take(D, (b) => near(b, x0, z0, x1, z1));

/* ---------- what several maps share ---------- */
/** Stone posts: a base and a capital on each. */
export const orders = (D, test, color = "#e9e3d6", { cap = 0.34, fin = "stone" } = {}) => { for (const [x, z, r, y0, y1, m] of D.def.posts) if (test(MATS[m], x, z, r, y1 - y0)) { D.turn(fin, color, [x, y0, z], [[0, 0], [r * 1.55, 0], [r * 1.55, 0.14], [r * 1.42, 0.17], [r * 1.36, 0.26], [r * 1.16, 0.32], [r * 1.02, 0.4]], { seg: 22 }), D.turn(fin, color, [x, y1 - cap - 0.12, z], [[r * 1.01, 0], [r * 1.12, 0.05], [r * 1.04, 0.09], [r * 1.12, 0.16], [r * 1.5, cap], [r * 1.56, cap + 0.02]], { seg: 22 }), D.box(fin, color, [x, y1 - 0.06, z], [r * 3.3, 0.12, r * 3.3], { r: 0.02 }); } };
/** Street lamps (kit.js lamp): the post kept, a foot, a neck and a proper head on it. */
export function streetLamps(D, kind = "old") {
  for (const l of D.def.marks.lights) {
    const post = D.def.posts.find((p) => Math.abs(p[0] - l.x) < 0.01 && Math.abs(p[1] - l.z) < 0.01 && p[2] < 0.1);
    if (!post) continue;
    const y = l.y, c = l.color ?? "#ffd9a0", at = (dy) => [l.x, y + dy, l.z];
    D.turn("painted", IRON, [l.x, post[3], l.z], [[0, 0], [0.2, 0], [0.2, 0.1], [0.15, 0.16], [0.13, 0.62], [0.1, 0.7], [0.085, 0.78]], { seg: 14 });
    if (kind === "old") {
      D.turn("painted", IRON, at(-0.36), [[0.085, 0], [0.13, 0.04], [0.09, 0.1], [0.07, 0.2]], { seg: 12 }), D.turn("glow", c, at(-0.14), [[0, 0], [0.12, 0], [0.19, 0.42], [0, 0.42]], { seg: 6 }), D.turn("painted", IRON, at(0.28), [[0.24, 0], [0.22, 0.05], [0.09, 0.2], [0.05, 0.24], [0.06, 0.29], [0, 0.35]], { seg: 6 });
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; D.tube("painted", IRON, [[l.x + Math.cos(a) * 0.125, y - 0.14, l.z + Math.sin(a) * 0.125], [l.x + Math.cos(a) * 0.2, y + 0.3, l.z + Math.sin(a) * 0.2]], 0.012, { sides: 5 }); }
    } else {
      for (const s of kind === "twin" ? [-1, 1] : [1]) D.tube("painted", "#59616a", [at(-0.5), [l.x, y + 0.2, l.z + s * 0.25], [l.x, y + 0.32, l.z + s * 1.1]], 0.05), D.box("painted", "#4a5259", [l.x, y + 0.34, l.z + s * 1.35], [0.34, 0.13, 0.7], { r: 0.05 }), D.box("glow", c, [l.x, y + 0.265, l.z + s * 1.35], [0.24, 0.03, 0.52], { r: 0.01 });
    }
  }
}
/** Low gilt walls (the layout's "gold", a meter high) as what they are: a railing of turned balusters with crystal between. */
export function gilt(D) {
  for (const b of take(D, (b, n) => n === "gold" && Math.abs(b[5] - b[4] - 1) < 0.02 && Math.min(b[2] - b[0], b[3] - b[1]) < 0.15)) {
    const [x, z, w, d] = cxz(b), ax = w > d, L = ax ? w : d, y = b[4], at = (a, h) => (ax ? [x + a, y + h, z] : [x, y + h, z + a]), S = (l, h, t) => (ax ? [l, h, t] : [t, h, l]), n = Math.max(1, Math.round(L / 1.6)), k = Math.round(L / (D.phone ? 0.5 : 0.2));
    D.box("gold", GOLD, at(0, 0.97), S(L + 0.06, 0.07, 0.13), { r: 0.025 }), D.box("gold", GOLD, at(0, 0.09), S(L, 0.05, 0.09), { r: 0.015 }), D.box("gold", GOLD, at(0, 0.8), S(L, 0.025, 0.04), { r: 0.01, seg: 1 });
    for (let i = 0; i <= n; i++) D.turn("gold", GOLD, at(-L / 2 + (i / n) * L, 0), [[0.07, 0], [0.07, 0.08], [0.04, 0.12], [0.045, 0.5], [0.03, 0.86], [0.06, 0.94], [0.06, 1.0], [0.03, 1.03], [0.055, 1.09], [0, 1.15]], { seg: 12 });
    for (let i = 0; i < k; i++) if ((i + 0.5) % (k / n) > 0.4) D.turn("painted", "#2b3a35", at(-L / 2 + ((i + 0.5) / k) * L, 0.1), [[0.012, 0], [0.012, 0.2], [0.024, 0.3], [0.012, 0.4], [0.012, 0.7]], { seg: 6 });
  }
}
/** The ceiling opened over a glazed vault: that part of the slab at `y` taken out, a white shaft up to a lit sky. r: [x0, z0, x1, z1]. */
export function atrium(D, [x0, z0, x1, z1], y, up, { sky = "#eaf6ff" } = {}) {
  for (const b of D.def.boxes.filter((b) => Math.abs(b[4] - y) < 0.01 && b[0] <= x0 && b[1] <= z0 && b[2] >= x1 && b[3] >= z1)) {
    at2(D, b[0], b[1], b[2], b[3]).length && D.def.boxes.push([b[0], b[1], b[2], z0, b[4], b[5], b[6]], [b[0], z1, b[2], b[3], b[4], b[5], b[6]], [b[0], z0, x0, z1, b[4], b[5], b[6]], [x1, z0, b[2], z1, b[4], b[5], b[6]]);
  }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  for (const [x, z, ry, l] of [[cx, z0, 0, w], [cx, z1, PI, w], [x0, cz, PI / 2, d], [x1, cz, -PI / 2, d]]) D.put("matte~", "#f3efe6", new THREE.PlaneGeometry(l, up), [x, y + up / 2, z], [0, ry, 0]);
  D.put("glow~", sky, new THREE.PlaneGeometry(w, d).rotateX(PI / 2), [cx, y + up, cz]);
  for (const s of [-1, 1]) D.box("gold~", GOLD, [cx, y - 0.03, cz + s * (d / 2 + 0.06)], [w + 0.36, 0.1, 0.16], { r: 0.02, seg: 1 }), D.box("gold~", GOLD, [cx + s * (w / 2 + 0.06), y - 0.03, cz], [0.16, 0.1, d + 0.1], { r: 0.02, seg: 1 });
}
/** The Crystal Palace in it: a glazed vault on iron ribs with a gilt ridge, or a crystal lantern on a gilt post. */
export function palace(D) {
  for (const f of D.def.marks.palace) {
    if (f.k === "arcade") {
      const w = f.w ?? 20, d = f.d ?? 14, y = f.y ?? 5.6, r = d / 2, sq = 0.42, n = Math.max(6, Math.round(w / 2.4)), at = (a, k = 1) => [Math.cos(a) * r * k, Math.sin(a) * r * sq * k];
      D.put("crystal", "#ffffff", new THREE.CylinderGeometry(r * 0.985, r * 0.985, w, D.phone ? 16 : 32, 1, true, 0, PI).rotateZ(PI / 2).scale(1, sq, 1).translate(f.x, y, f.z));
      const arc = (x, rr, k, fin, c) => D.tube(fin, c, Array.from({ length: 15 }, (_, i) => { const [z, h] = at((i / 14) * PI, k); return [x, y + h, f.z + z]; }), rr, { n: D.phone ? 16 : 30, sides: 6 });
      for (let i = 0; i <= n; i++) { const x = f.x - w / 2 + (i / n) * w; arc(x, 0.055, 1, "painted", "#2b3a35"), D.phone || arc(x, 0.022, 1.03, "gold", GOLD); }
      for (let i = 1; i < 12; i++) { const [z, h] = at((i / 12) * PI); D.tube("painted", "#2b3a35", [[f.x - w / 2, y + h, f.z + z], [f.x + w / 2, y + h, f.z + z]], 0.024, { sides: 5 }); }
      const top = y + r * sq;
      D.box("gold", GOLD, [f.x, top + 0.07, f.z], [w + 0.4, 0.13, 0.2], { r: 0.03 });
      if (!D.phone) for (let i = 0, m = Math.round(w / 0.4); i < m; i++) D.turn("gold", GOLD, [f.x - w / 2 + ((i + 0.5) * w) / m, top + 0.13, f.z], [[0.035, 0], [0.05, 0.06], [0.016, 0.12], [0.03, 0.19], [0, 0.27]], { seg: 6 });
      for (const s of [-1, 1]) {
        D.put("crystal", "#ffffff", new THREE.CircleGeometry(r * 0.985, 32, 0, PI).scale(1, sq, 1).rotateY((s * PI) / 2).translate(f.x + (s * w) / 2, y, f.z));
        for (let i = 1; i < 8; i++) { const [z, h] = at((i / 8) * PI, 0.98); D.tube("painted", "#2b3a35", [[f.x + (s * w) / 2, y, f.z], [f.x + (s * w) / 2, y + h, f.z + z]], 0.03, { sides: 5 }); }
        D.turn("gold", GOLD, [f.x + s * (w / 2 + 0.05), top + 0.1, f.z], [[0.12, 0], [0.16, 0.1], [0.07, 0.24], [0.14, 0.4], [0.05, 0.6], [0.02, 0.95], [0, 1.1]], { seg: 14 });
      }
      for (const s of [-1, 1]) D.box("gold", GOLD, [f.x, y + 0.02, f.z + s * r], [w + 0.2, 0.1, 0.14], { r: 0.03 });
    } else {
      const h = f.h ?? 3.2, y0 = f.y ?? 0;
      D.turn("stone", "#efe9dc", [f.x, y0, f.z], [[0, 0], [0.4, 0], [0.4, 0.12], [0.3, 0.18], [0.26, 0.42], [0.2, 0.5]], { seg: 8 }), D.turn("gold", GOLD, [f.x, y0 + 0.45, f.z], [[0.13, 0], [0.15, 0.08], [0.08, 0.18], [0.07, h * 0.4], [0.11, h * 0.42], [0.07, h * 0.45], [0.06, h - 0.75], [0.16, h - 0.6], [0.22, h - 0.5], [0, h - 0.48]], { seg: 14 });
      D.put("crystal", "#ffffff", new THREE.OctahedronGeometry(0.42, 1).scale(1, 1.55, 1).toNonIndexed().translate(f.x, y0 + h + 0.62, f.z)), D.ball("glow", "#fff3d4", [f.x, y0 + h + 0.56, f.z], [0.1, 0.24, 0.1], { seg: 8 });
      for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.4; D.tube("gold", GOLD, [[f.x + Math.cos(a) * 0.12, y0 + h - 0.05, f.z + Math.sin(a) * 0.12], [f.x + Math.cos(a) * 0.5, y0 + h + 0.55, f.z + Math.sin(a) * 0.5], [f.x + Math.cos(a) * 0.08, y0 + h + 1.3, f.z + Math.sin(a) * 0.08]], 0.022); }
      D.turn("gold", GOLD, [f.x, y0 + h + 1.24, f.z], [[0.1, 0], [0.12, 0.05], [0.03, 0.14], [0.06, 0.22], [0, 0.42]], { seg: 10 });
    }
  }
}
/** A bench (kit.js: 1.8 × 0.5 × 0.45): slats on cast legs, its back to whichever side is a wall or not at all. */
export function benches(D) {
  for (const b of take(D, (b, n) => n === "darkwood" && Math.abs(b[5] - b[4] - 0.45) < 0.02 && (is(b, 1.8, 0.5) || is(b, 0.5, 1.8)))) {
    const [x, z, w, d] = cxz(b), ax = w > d, y = b[4], R = (a, h, o) => (ax ? [x + a, y + h, z + o] : [x + o, y + h, z + a]), S = (l, h, t) => (ax ? [l, h, t] : [t, h, l]);
    for (let i = 0; i < 4; i++) D.box("wood", "#8a5a34", R(0, 0.425, -0.19 + i * 0.127), S(1.8, 0.045, 0.105), { r: 0.012, seg: 1 });
    for (const s of [-0.72, 0.72]) D.box("painted", IRON, R(s, 0.36, 0), S(0.06, 0.06, 0.46), { r: 0.015, seg: 1 }), [-1, 1].forEach((q) => D.tube("painted", IRON, [R(s, 0.36, q * 0.17), R(s, 0.14, q * 0.2), R(s, 0.01, q * 0.25)], 0.024)), D.tube("painted", IRON, [R(s, 0.16, -0.19), R(s, 0.24, 0), R(s, 0.16, 0.19)], 0.014);
  }
}
/** Trees and palms of the layout, for arena-beyond.js to plant; their plain posts left out. */
export function trees(D) {
  const list = D.def.marks.props.filter((p) => p.k === "tree"), set = new Set(list.map((p) => `${p.x},${p.z}`));
  D.skip({ post: (p, n) => n === "wood" && set.has(`${p[0]},${p[1]}`) });
  D.plants = { palms: [], trees: [], big: [], tufts: [], ...D.plants };
  for (const p of list) (p.kind === "leafy" ? D.plants.trees : D.plants.palms).push({ x: p.x, z: p.z, y: 0, h: p.h ?? 6 });
}
/** A mooring of cloth over a stall: four poles, a striped roof with a sag and a scalloped hem. */
export function canopy(D, x, z, w, d, y, [a, b]) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.tube("wood", "#7a5230", [[x + sx * (w / 2 - 0.12), 0, z + sz * (d / 2 - 0.12)], [x + sx * (w / 2 - 0.12), y - 0.02 + (sz < 0 ? 0.3 : 0), z + sz * (d / 2 - 0.12)]], 0.045, { sides: 7 });
  const n = Math.round(w / 0.4) | 1;
  for (let i = 0; i < n; i++) surf(D, "cloth", i % 2 ? b : a, (u, v) => { const X = -w / 2 + ((i + u) * w) / n, q = v * 1.24 - 0.12, k = Math.min(1, Math.max(0, q)), over = q < 0 ? -q : q > 1 ? q - 1 : 0; return [x + X, y + 0.3 * (1 - k) - 0.11 * Math.sin(k * PI) * (0.6 + 0.4 * Math.cos((X / w) * TAU)) - over * 2.1 * (0.6 + 0.4 * Math.sin(u * PI)), z - d / 2 - 0.05 + (d + 0.1) * k]; }, 3, 12);
  D.tube("wood", "#7a5230", [[x - w / 2, y + 0.29, z - d / 2 + 0.1], [x + w / 2, y + 0.29, z - d / 2 + 0.1]], 0.03), D.tube("wood", "#7a5230", [[x - w / 2, y - 0.02, z + d / 2 - 0.1], [x + w / 2, y - 0.02, z + d / 2 - 0.1]], 0.03);
}
/** A heap: things of one kind piled in a tray. */
export const heap = (D, x, y, z, w, d, colors, r, seed, fin = "matte") => { const nx = Math.max(1, Math.floor(w / (r * 1.9))), nz = Math.max(1, Math.floor(d / (r * 1.9))); for (let k = 0; k < (D.phone ? 1 : 2); k++) for (let i = 0; i < nx - k; i++) for (let j = 0; j < nz - k; j++) D.ball(fin, pick(colors, i * 7 + j * 3 + k, seed), [x - w / 2 + (i + 0.5 + k / 2) * (w / nx) + 0.01 * h1(i, j), y + r * 0.9 + k * r * 1.45, z - d / 2 + (j + 0.5 + k / 2) * (d / nz)], r, { seg: 7 }); };
export const crateOf = (D, x, y, z, w, h, d) => { D.box("wood", "#8d6a42", [x, y + 0.02, z], [w, 0.03, d], { r: 0.005, seg: 1 }); for (const s of [-1, 1]) for (let q = 0; q < 2; q++) D.box("wood", "#a27b4d", [x, y + h * (0.28 + q * 0.5), z + s * (d / 2 - 0.012)], [w, h * 0.38, 0.022], { r: 0.005, seg: 1 }), D.box("wood", "#a27b4d", [x + s * (w / 2 - 0.012), y + h * (0.28 + q * 0.5), z], [0.022, h * 0.38, d], { r: 0.005, seg: 1 }); };
export const pot = (D, x, y, z, h, color, k = 0) => D.turn("stone", color, [x, y, z], [[[0, 0], [0.2, 0], [0.34, 0.3], [0.3, 0.62], [0.13, 0.8], [0.12, 0.88], [0.18, 1], [0.13, 0.99], [0.09, 0.86]], [[0, 0], [0.16, 0], [0.4, 0.45], [0.36, 0.7], [0.2, 0.92], [0.24, 1], [0.18, 1], [0.16, 0.9]], [[0, 0], [0.26, 0], [0.32, 0.5], [0.4, 1], [0.34, 1], [0.26, 0.4]]][k % 3].map(([r, y1]) => [r * h, y1 * h]), { seg: 16 });
/** A counter's goods, by what it sells. */
export function goods(D, b, kind, seed) {
  const [x, z, w, d] = cxz(b), y = b[5], n = 4, s = w / n;
  if (kind === "fruit") for (let i = 0; i < n; i++) for (const q of [-1, 1]) crateOf(D, x - w / 2 + (i + 0.5) * s, y, z + (q * d) / 4, s - 0.05, 0.16, d / 2 - 0.05), heap(D, x - w / 2 + (i + 0.5) * s, y + 0.06, z + (q * d) / 4, s - 0.12, d / 2 - 0.12, [["#e8871e", "#f09a2c"], ["#b8261f", "#d03a2a"], ["#8fb52c", "#a7c63e"], ["#f0c52e", "#e8b521"], ["#5d2a5e", "#74387a"], ["#d8d06a", "#c2be4c"]][(i * 2 + q + seed + 6) % 6], 0.065, seed + i);
  else if (kind === "spice") for (let i = 0; i < 5; i++) for (const q of [-1, 1]) { const X = x - w / 2 + (i + 0.5) * (w / 5), Z = z + (q * d) / 4, c = pick(["#c9531c", "#d99a1e", "#8a2f1c", "#5f7a2c", "#c7a25a", "#7a4a86", "#e2c640"], i * 2 + q + 3, seed); D.turn("cloth", "#c8ae80", [X, y, Z], [[0, 0], [0.18, 0], [0.22, 0.12], [0.21, 0.2], [0.23, 0.22], [0.18, 0.21]], { seg: 14 }), D.turn("matte", c, [X, y + 0.17, Z], [[0.19, 0], [0.1, 0.13], [0, 0.23]], { seg: 14 }); }
  else if (kind === "pots") for (let i = 0; i < 7; i++) pot(D, x - w / 2 + 0.22 + (i * (w - 0.44)) / 6, y, z + (i % 2 ? 0.24 : -0.22), 0.34 + 0.2 * h1(i, seed), pick(["#b4603a", "#1f7f86", "#d8c49a", "#2b5f9e", "#8a3f2a"], i, seed), i);
  else if (kind === "cloth") for (let i = 0; i < 9; i++) D.tube("cloth", pick(["#a8322d", "#1f7f86", "#d9a12e", "#6b3f7f", "#e8dcc0", "#2f6f4a", "#2b5f9e"], i, seed), [[x - w / 2 + 0.2 + i * 0.27, y + 0.09 + (i % 2) * 0.13, z - d / 2 + 0.1], [x - w / 2 + 0.2 + i * 0.27, y + 0.09 + (i % 2) * 0.13, z + d / 2 - 0.1]], 0.1, { sides: 10 });
  else for (let i = 0; i < 6; i++) D.turn("gold", i % 2 ? "#d8a24a" : "#b8743a", [x - w / 2 + 0.25 + (i * (w - 0.5)) / 5, y, z + (i % 2 ? 0.2 : -0.18)], [[0, 0], [0.09, 0], [0.05, 0.05], [0.14, 0.16], [0.16, 0.24], [0.08, 0.36], [0.03, 0.42], [0.05, 0.47], [0, 0.54]].map(([r, h]) => [r, h * (0.7 + 0.5 * h1(i, seed))]), { seg: 14 });
}
export const SELL = ["fruit", "spice", "pots", "cloth", "brass", "fruit"];
/** A market stall in the size of its counter: a skirt of cloth, goods, a canopy. */
export function stall(D, b, i, cloth) {
  const [x, z, w, d] = cxz(b), h = b[5];
  D.box("wood", "#8a6038", [x, h - 0.03, z], [w, 0.06, d], { r: 0.012 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box("wood", "#6d4828", [x + sx * (w / 2 - 0.06), h / 2, z + sz * (d / 2 - 0.06)], [0.09, h, 0.09], { r: 0.01, seg: 1 });
  for (const s of [-1, 1]) surf(D, "cloth", cloth[0], (u, v) => [x + (u - 0.5) * (w - 0.04), h - 0.06 - v * (h - 0.12), z + s * (d / 2 - 0.02 + 0.03 * Math.sin(u * 34) * v)], D.phone ? 16 : 44, 3), surf(D, "cloth", cloth[0], (u, v) => [x + s * (w / 2 - 0.02 + 0.03 * Math.sin(u * 18) * v), h - 0.06 - v * (h - 0.12), z + (u - 0.5) * (d - 0.04)], 20, 3);
  goods(D, b, SELL[i % SELL.length], i + 3), canopy(D, x, z, w + 0.6, Math.max(d + 1, 2.2), 2.4, cloth);
}
export const CLOTHS = [["#c8553d", "#f4ead2"], ["#dba02f", "#f7eed8"], ["#2f6f8f", "#f1ead6"], ["#5f8a35", "#f3ecd4"], ["#8a3f5a", "#f4e8d6"]];
/** Walls clad in boards, lapped course on course: those boxes left out and drawn again as their siding. */
export function siding(D, test, color, { course = 0.2 } = {}) {
  for (const b of take(D, test)) {
    const [x, z, w, d] = cxz(b), n = Math.max(1, Math.round((b[5] - b[4]) / course)), h = (b[5] - b[4]) / n, c = new THREE.Color();
    D.box("matte", c.set(color).multiplyScalar(0.8), [x, (b[4] + b[5]) / 2, z], [w - 0.02, b[5] - b[4], d - 0.02], { r: 0.005, seg: 1 });
    if (!D.phone) for (let i = 0; i < n; i++) D.put("matte", c.set(color).multiplyScalar(0.96 + 0.07 * h1(i, b[0] + b[1])), w > d ? lap(w, h, d) : lap(d, h, w).rotateY(PI / 2), [x, b[4] + (i + 0.5) * h, z]);
  }
}
/** One course: a board either side of the wall, each proud at its foot. */
function lap(L, h, t) {
  const a = t / 2 + 0.022, b = t / 2 + 0.004, l = L / 2 + 0.004, P = [];
  for (const s of [1, -1]) for (const q of [[[-l, -h / 2, a], [l, -h / 2, a], [l, h / 2, b], [-l, h / 2, b]], [[-l, -h / 2, b - 0.01], [l, -h / 2, b - 0.01], [l, -h / 2, a], [-l, -h / 2, a]]]) for (const i of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) P.push(q[i][0], q[i][1], q[i][2] * s);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.computeVertexNormals();
  return g;
}
export const GREENS = ["#3f6b2c", "#4f7f35", "#5f8f3f"], JUNGLE = ["#2f5a26", "#3f7030", "#4f8434", "#6a9a3c"];
/** A grown hedge or bed in the size of its box: leaves over the whole of it. */
export function hedge(D, b, { colors = GREENS, blooms = null, curb = null, seed = 1, l = 0.2, thick = 34 } = {}) {
  const [x, z, w, d] = cxz(b), y0 = b[4], y1 = b[5], h = y1 - y0, area = 2 * (w + d) * h + w * d, n = Math.min(D.phone ? 260 : 3400, Math.round(area * (D.phone ? 7 : thick))), list = [];
  if (curb) D.box("stone", curb, [x, y0 + h * 0.24, z], [w, h * 0.48, d], { r: 0.05 }), D.box("stone", curb, [x, y0 + h * 0.5, z], [w + 0.08, 0.09, d + 0.08], { r: 0.02 });
  D.box("cloth", "#22381a", [x, y0 + h / 2 + (curb ? h * 0.16 : 0), z], [w - 0.16, h * (curb ? 0.62 : 1) - 0.1, d - 0.16], { r: Math.min(0.12, w / 4, d / 4) });
  for (let i = 0; i < n; i++) {
    const top = h1(i, seed) * area < w * d, u = h1(i, seed + 1), s = h1(i, seed + 2), sd = h1(i, seed + 3) < 0.5 ? -1 : 1, onX = h1(i, seed + 4) < w / (w + d), y = y0 + (curb ? h * 0.5 : 0) + s * h * (curb ? 0.5 : 1), size = Math.min(l / 0.2, Math.max(0.6, d)) * (0.2 + 0.12 * h1(i, 18));
    const p = top ? [x + (u - 0.5) * w, y1 - 0.04 + 0.05 * h1(i, 9), z + (s - 0.5) * d] : onX ? [x + (u - 0.5) * w, y, z + sd * (d / 2 - 0.05)] : [x + sd * (w / 2 - 0.05), y, z + (u - 0.5) * d];
    list.push({ p, n: top ? [0, 1, 0] : onX ? [0, 0.25, sd] : [sd, 0.25, 0], l: size, c: blooms && h1(i, 17) < 0.16 ? pick(blooms, i, seed) : pick(colors, i, seed), k: 0.7 + (0.3 * (p[1] - y0)) / h });
  }
  leaves(D, list, seed);
}
/** A creeper down (or up) a wall: its stems, and leaves thick at the top. at(a, y) a place on the wall; n its face. */
export function creeper(D, at, n, w, h, { seed = 1, colors = GREENS, down = false, thick = 26, l = 0.24 } = {}) {
  const list = [], m = Math.round(w * h * (D.phone ? 5 : thick));
  for (let i = 0; i < m; i++) { const a = h1(i, seed), y = h1(i, seed + 1), k = down ? y : 1 - y, edge = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(a * 9 + seed) * Math.sin(a * 23 + seed * 2)); if (k < 1 - edge) continue; const p = at((a - 0.5) * w, y * h); list.push({ p: [p[0] + n[0] * 0.08 * h1(i, 5), p[1], p[2] + n[2] * 0.08 * h1(i, 5)], n: [n[0], 0.35, n[2]], l: l * (0.7 + 0.6 * h1(i, 6)), c: pick(colors, i, seed), k: 0.75 + 0.35 * y }); }
  for (let q = 0; q < Math.max(2, Math.round(w * 1.2)) && !D.phone; q++) { const a = (h1(q, seed + 7) - 0.5) * w * 0.9, k = 0.5 + 0.5 * h1(q, seed + 8); D.tube("wood", "#4f3c28", [0, 0.25, 0.5, 0.75, 1].map((t) => { const p = at(a + 0.25 * Math.sin(t * 5 + q), down ? h - t * h * k : t * h * k); return [p[0] + n[0] * 0.03, p[1], p[2] + n[2] * 0.03]; }), 0.018, { sides: 5 }); }
  leaves(D, list, seed + 3);
}
/** A box built of blocks: courses with their joints, worn edges, a slab floor on top. */
export function masonry(D, b, { size = [1.25, 0.66], color = "#8f8b7c", moss = 0.4, seed = 1, top = true, sides = "x0x1z0z1", deep = 0.36 } = {}) {
  const [x0, z0, x1, z1, y0, y1] = b, w = x1 - x0, d = z1 - z0, h = y1 - y0, [bw, bh] = D.phone ? [size[0] * 2, size[1] * 1.6] : size, rows = Math.max(1, Math.round(h / bh)), rh = h / rows, dp = Math.min(deep, w / 2, d / 2), tone = (i, k) => new THREE.Color(color).lerp(new THREE.Color("#4d5f30"), moss * (0.15 + 0.85 * h1(i, k + seed)) * 0.75).multiplyScalar(0.8 + 0.34 * h1(i, k + seed + 5));
  D.box("rock", new THREE.Color(color).multiplyScalar(0.42), [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [w - 0.12, h - 0.1, d - 0.12], { r: 0.02, seg: 1 });
  let id = Math.round(Math.abs(x0 * 7 + z0 * 13 + y0 * 3)) + seed * 50;
  for (const [s, L, put] of [["z0", w, (a) => [x0 + a, z0 + dp / 2]], ["z1", w, (a) => [x0 + a, z1 - dp / 2]], ["x0", d, (a) => [x0 + dp / 2, z0 + a]], ["x1", d, (a) => [x1 - dp / 2, z0 + a]]]) {
    if (!sides.includes(s)) continue;
    for (let r = 0; r < rows; r++) for (let a = 0, i = 0; a < L - 0.02; i++, id++) {
      let q = bw * (0.7 + 0.65 * h1(id, 1));
      if (r % 2 && !i) q *= 0.55;
      if (L - a - q < bw * 0.4) q = L - a;
      const [px, pz] = put(a + q / 2), along = s[0] === "z", sink = 0.035 * h1(id, 2);
      D.box("rock", tone(id, 3), [px + (along ? 0 : s === "x0" ? sink : -sink), y0 + (r + 0.5) * rh, pz + (along ? (s === "z0" ? sink : -sink) : 0)], along ? [q - 0.025, rh - 0.022, dp] : [dp, rh - 0.022, q - 0.025], { r: 0.05, seg: 1, y0: 0 }), (a += q);
    }
  }
  if (top) { const nx = Math.max(1, Math.round(w / (bw * 1.1))), nz = Math.max(1, Math.round(d / (bw * 0.9))); if (nx * nz < 900) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++, id++) D.box("rock", tone(id, 4).multiplyScalar(1.06), [x0 + ((i + 0.5) * w) / nx, y1 - 0.09 - 0.02 * h1(id, 5), z0 + ((j + 0.5) * d) / nz], [w / nx - 0.02, 0.18, d / nz - 0.02], { r: 0.04, seg: 1, y0: 0 }); }
}
/** A column of drums, whole or broken off at its top. */
export function drums(D, [x, z, r, y0, y1], { color = "#99958a", broken = false, moss = 0.35, seed = 1 } = {}) {
  const h = y1 - y0, n = Math.max(2, Math.round(h / 0.8)), k = h / n;
  D.box("rock", color, [x, y0 + 0.12, z], [r * 2.7, 0.24, r * 2.7], { r: 0.05 });
  for (let i = 0; i < n; i++) { const c = new THREE.Color(color).lerp(new THREE.Color("#4d5f30"), moss * h1(i, seed)).multiplyScalar(0.84 + 0.28 * h1(i, seed + 1)), last = broken && i === n - 1; D.turn("rock", c, [x + 0.05 * (h1(i, seed + 2) - 0.5), y0 + i * k, z + 0.05 * (h1(i, seed + 3) - 0.5)], [[0, 0], [r * 0.95, 0], [r, 0.05], [r * (last ? 0.98 : 1), k - (last ? 0.2 : 0.05)], [r * (last ? 0.7 : 0.95), k], [0, k * (last ? 0.86 : 1)]], { seg: 18 }); }
  if (!broken) D.turn("rock", color, [x, y1 - 0.42, z], [[r, 0], [r * 1.1, 0.08], [r * 1.35, 0.22]], { seg: 18 }), D.box("rock", color, [x, y1 - 0.1, z], [r * 2.9, 0.2, r * 2.9], { r: 0.04 });
}
/** A wheeled bin, a mailbox, a café's table and chairs: the street's small things. */
export function bin(D, b, color) { const [x, z, w, d] = cxz(b), h = b[5]; D.put("rubber", color, new THREE.CylinderGeometry(0.62, 0.5, h - 0.14, 4, 1).rotateY(PI / 4).scale(w * 1.05, 1, d * 1.05), [x, (h - 0.14) / 2 + 0.06, z]), D.box("rubber", new THREE.Color(color).multiplyScalar(0.7), [x, h - 0.05, z], [w, 0.1, d + 0.04], { r: 0.04 }), D.tube("rubber", DARK, [[x - w * 0.3, h - 0.1, z - d / 2 - 0.02], [x + w * 0.3, h - 0.1, z - d / 2 - 0.02]], 0.022); for (const s of [-1, 1]) D.put("rubber", "#17191b", new THREE.CylinderGeometry(0.12, 0.12, 0.06, 14).rotateZ(PI / 2), [x + s * w * 0.4, 0.12, z - d * 0.36]); }
export function tableSet(D, x, z, y0 = 0, { r = 0.62, h = 0.75, top = "#e9e4d8", chairs = 3, turn = 0, chair = "#2f5a48" } = {}) {
  D.turn("stone", top, [x, y0 + h - 0.05, z], [[0, 0], [r, 0], [r + 0.01, 0.025], [r, 0.05], [0, 0.05]], { seg: 26 }), D.turn("painted", IRON, [x, y0, z], [[0, 0.03], [0.26, 0.02], [0.27, 0], [0.24, 0.05], [0.05, 0.09], [0.035, 0.2], [0.035, h - 0.05]], { seg: 14 });
  for (let i = 0; i < chairs; i++) { const a = turn + (i / chairs) * TAU, c = Math.cos(a), s = Math.sin(a), at = (u, y, v) => [x + c * (r + 0.32 + u) - s * v, y0 + y, z + s * (r + 0.32 + u) + c * v]; D.box("wood", "#a9774a", at(0, 0.45, 0), [0.4, 0.035, 0.4], { rot: [0, -a, 0], r: 0.015, seg: 1 }); for (const [u, v] of [[-0.17, -0.17], [-0.17, 0.17], [0.17, -0.17], [0.17, 0.17]]) D.tube("painted", chair, [at(u, 0, v), at(u, u > 0 ? 0.88 : 0.44, v)], 0.013, { sides: 5 }); for (const y of [0.62, 0.74, 0.86]) D.tube("painted", chair, [at(0.17, y, -0.17), at(0.2, y + 0.01, 0), at(0.17, y, 0.17)], 0.012, { sides: 5 }); }
}
