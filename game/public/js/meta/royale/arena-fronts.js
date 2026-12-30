// Façades (arena-dress.js): what makes a plain wall of a layout a building. A front is one side of a box, seen from in
// front of it: `a` meters along from its left end, `y` up, `out` toward you. On it go windows with real reveals, sills and
// bars, doors in their frames, cornices, balconies, shutters, awnings, pipes and lamps, floor by floor, picked from the
// wall's own seed, so everyone sees the same street. A row is a street's worth of houses past the map's edge.
//   const F = front(D, [x0, z0, x1, z1, y0, y1], "z1")     F.L, F.H   F.box(fin, color, a, y, out, [w, h, d])
//   riad(F, seed) · town(F, seed) · works(F, seed)          a whole front in a style
//   row(D, "N", { h, w, mats, style, roof })                houses along an edge of the map, facing in
import * as THREE from "three";
import { MATS } from "./arenas/kit.js";
import { h1, rope, surf } from "./poi-dress.js";

const PI = Math.PI;
export const pick = (list, i, k = 0) => list[Math.floor(h1(i, k) * list.length) % list.length];
/** Leaf cards: list of { p: [x, y, z], n: [x, y, z] (its face), l (m), c (color) }. */
export function leaves(D, list, seed = 1) {
  const P = [], N = [], U = [], C = [], I = [], c = new THREE.Color(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), q = new THREE.Vector3();
  list.forEach(({ p, n, l, c: tone, k = 1 }, i) => {
    q.set(n[0] + (h1(i, seed + 11) - 0.5) * 0.9, n[1] + (h1(i, seed + 12) - 0.5) * 0.7, n[2] + (h1(i, seed + 13) - 0.5) * 0.9).normalize();
    t1.set(h1(i, seed + 14) - 0.5, h1(i, seed + 15) - 0.5, h1(i, seed + 16) - 0.5).cross(q).normalize(), t2.crossVectors(q, t1), c.set(tone).multiplyScalar((0.62 + 0.5 * h1(i, seed + 19)) * k);
    const v = P.length / 3;
    for (const [a, e] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push(p[0] + (t1.x * a + t2.x * e) * l * 0.5, p[1] + (t1.y * a + t2.y * e) * l * 0.5, p[2] + (t1.z * a + t2.z * e) * l * 0.5), N.push(q.x, q.y, q.z), U.push((a + 1) / 2, (e + 1) / 2), C.push(c.r, c.g, c.b);
    I.push(v, v + 1, v + 2, v, v + 2, v + 3);
  });
  if (!I.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)), g.setAttribute("aFace", new THREE.BufferAttribute(new Float32Array(P.length).fill(9), 3)), g.setIndex(I);
  D.parts.push(["leaf", g]);
}
const DARKGLASS = "#26333b", IRON = "#23282c", STONE = "#cfc6b4";

/** One side of a box as a front: "z1" looks toward +z, "z0" −z, "x1" +x, "x0" −x. grow: a room's walls stand half their thickness past its lines (WALL). */
export const WALL = 0.15;
export function front(D, b, side, grow = 0) {
  const x0 = b[0] - grow, z0 = b[1] - grow, x1 = b[2] + grow, z1 = b[3] + grow, y0 = b[4], y1 = b[5], L = side[0] === "z" ? x1 - x0 : z1 - z0, ry = { z1: 0, z0: PI, x1: PI / 2, x0: -PI / 2 }[side];
  const at = { z1: (a, y, o) => [x0 + a, y0 + y, z1 + o], z0: (a, y, o) => [x1 - a, y0 + y, z0 - o], x1: (a, y, o) => [x1 + o, y0 + y, z1 - a], x0: (a, y, o) => [x0 - o, y0 + y, z0 + a] }[side];
  return {
    D, L, H: y1 - y0, at, ry, b, side,
    box: (fin, color, a, y, out, size, o = {}) => D.box(fin, color, at(a, y, out), size, { r: 0.02, seg: 1, ...o, rot: [0, ry, 0] }),
    /** Tilted about the wall's own line: an awning, a sill's slope. */
    tilt: (fin, color, a, y, out, size, rx, o = {}) => D.put(fin, color, new THREE.BoxGeometry(...size).rotateX(rx), at(a, y, out), [0, ry, 0], o),
    cut: (fin, color, a, y, out, pts, depth, o = {}) => D.cut(fin, color, at(a, y, out), pts, depth, { bevel: 0.012, ...o, rot: [0, ry, 0] }),
    geo: (fin, color, a, y, out, g, o) => D.put(fin, color, g, at(a, y, out), [0, ry, 0], o),
    tube: (fin, color, pts, r, o) => D.tube(fin, color, pts.map((p) => at(...p)), r, o),
    turn: (fin, color, a, y, out, prof, o) => D.turn(fin, color, at(a, y, out), prof, o),
    ball: (fin, color, a, y, out, r, o) => D.ball(fin, color, at(a, y, out), r, o),
    sign: (a, y, out, size, draw, o = {}) => D.sign(at(a, y, out), size, draw, { rot: [0, ry, 0], ...o }),
    surf: (fin, color, f, n, m, o) => surf(D, fin, color, (u, v) => at(...f(u, v)), n, m, o),
  };
}
/** An arch's outline: w wide, h tall to its crown, round or pointed, its foot at y 0. */
export const archPts = (w, h, pointed = 0) => { const r = w / 2, s = h - r * (1 + pointed * 0.35), n = 8, out = [[-r, 0], [-r, s]]; for (let i = 1; i < n * 2; i++) { const t = (i / (n * 2)) * PI, x = -Math.cos(t) * r, y = Math.sin(t) * r * (1 + pointed * 0.35 * Math.sin(t) ** 2); out.push([x, s + y]); } out.push([r, s], [r, 0]); return out; };
/** The stone (or brick) round an opening's head: an arch's ring. */
export function ring(F, fin, color, a, y, out, w, h, { t = 0.16, d = 0.14, pointed = 0, legs = true } = {}) {
  const o = archPts(w + t * 2, h + t, pointed), i = archPts(w, h, pointed), s = F.D.shape(legs ? o : o.slice(1, -1)), p = new THREE.Path();
  (legs ? i : i.slice(1, -1)).forEach(([x, q], k) => (k ? p.lineTo(x, q) : p.moveTo(x, q)));
  if (legs) { const all = [...o, ...[...i].reverse()]; return F.cut(fin, color, a, y, out, all, d); }
  s.holes.length = 0;
  return F.cut(fin, color, a, y, out, [...o.slice(1, -1), ...[...i.slice(1, -1)].reverse()], d);
}

/** A sash or casement window: w × h, its middle a, its sill at y. */
export function sash(F, a, y, w, h, { frame = "#eee9dd", bars = [2, 3], stone = STONE, sill = true, head = true, lit = 0, shutter = null, box = null, seed = 1, deep = 0.05, surround = 0.11 } = {}) {
  const glow = lit > h1(seed, 9);
  F.box("matte", stone, a, y + h / 2, 0.01, [w + surround * 2, h + surround * 1.4, 0.05]);
  F.geo(glow ? "glow" : "pane", glow ? pick(["#ffcf8a", "#ffd9a0", "#f7bd72"], seed, 3) : DARKGLASS, a, y + h / 2, 0.04, new THREE.PlaneGeometry(w - 0.04, h - 0.04));
  for (const s of [-1, 1]) F.box("painted", frame, a + s * (w / 2 - 0.03), y + h / 2, deep, [0.07, h, 0.06]);
  F.box("painted", frame, a, y + h - 0.035, deep, [w, 0.07, 0.06]), F.box("painted", frame, a, y + 0.04, deep, [w, 0.08, 0.06]), F.box("painted", frame, a, y + h * 0.52, deep + 0.005, [w - 0.1, 0.05, 0.05]);
  if (!F.D.phone) { for (let i = 1; i < bars[0]; i++) F.box("painted", frame, a - w / 2 + (w * i) / bars[0], y + h / 2, deep - 0.005, [0.026, h - 0.1, 0.03]); for (let i = 1; i < bars[1]; i++) F.box("painted", frame, a, y + (h * i) / bars[1], deep - 0.008, [w - 0.1, 0.024, 0.026]); }
  if (sill) F.box("matte", stone, a, y - 0.06, 0.1, [w + 0.36, 0.1, 0.24]);
  if (head) F.box("matte", stone, a, y + h + 0.13, 0.06, [w + 0.4, 0.16, 0.16]), F.box("matte", stone, a, y + h + 0.23, 0.1, [w + 0.52, 0.06, 0.24]);
  if (shutter) for (const s of [-1, 1]) {
    const c = a + s * (w * 0.76 + 0.06), sw = w * 0.48;
    F.box("wood", shutter, c, y + h / 2, 0.05, [sw, h + 0.04, 0.045]);
    if (!F.D.phone) for (let q = 0; q < Math.floor(h / 0.11); q++) F.tilt("painted", shutter, c, y + 0.09 + q * 0.11, 0.08, [sw - 0.1, 0.075, 0.018], 0.6);
  }
  if (box) flowers(F, a, y + 0.02, 0.24, w + 0.1, box, seed);
}
/** A window box: its trough, leaves and blooms. */
export function flowers(F, a, y, out, w, colors, seed = 1) {
  F.box("wood", "#6b4a2e", a, y + 0.04, out, [w, 0.2, 0.24]);
  const n = Math.round(w * (F.D.phone ? 9 : 34)), list = [];
  for (let i = 0; i < n; i++) { const hang = h1(i, seed + 5) < 0.3, x = a - w / 2 + 0.06 + ((i + 0.5) / n) * (w - 0.12), up = hang ? -0.12 * h1(i, seed + 6) : 0.12 + 0.22 * h1(i, seed), o = out + (hang ? 0.14 : (h1(i, seed + 2) - 0.4) * 0.22); list.push({ p: F.at(x, y + up, o), n: [0, 0.8, 0], l: 0.13 + 0.07 * h1(i, seed + 7), c: pick(["#3e6b2c", "#4f7f35", "#5c8a3e"], i, seed) }); if (h1(i, seed + 8) < 0.42 && (!F.D.phone || i % 2)) F.ball("matte", pick(colors, i, seed), x, y + up + 0.05, o + 0.03, 0.035 + 0.02 * h1(i, 4), { seg: 5 }); }
  leaves(F.D, list, Math.round(seed));
}
/** A paneled door in its frame, a step before it and a light over it. */
export function door(F, a, w, h, { color = "#2f5a48", stone = STONE, step = true, fan = true, knob = "#d8b45a", light = false, y = 0 } = {}) {
  F.box("matte", stone, a, y + h / 2 + 0.06, 0.03, [w + 0.42, h + 0.3, 0.1]);
  F.box("wood", color, a, y + h / 2 - (fan ? 0.17 : 0), 0.07, [w, h - (fan ? 0.38 : 0.02), 0.06]);
  if (fan) F.geo("pane", DARKGLASS, a, y + h - 0.17, 0.085, new THREE.PlaneGeometry(w, 0.3)), F.box("painted", color, a, y + h - 0.34, 0.09, [w, 0.05, 0.06]);
  for (const s of [-1, 1]) for (const [q, hh] of [[0.24, 0.34], [0.58, 0.32]]) F.box("wood", new THREE.Color(color).multiplyScalar(0.78), a + s * w * 0.23, y + h * q, 0.1, [w * 0.34, h * hh, 0.03], { r: 0.012 });
  F.ball("gold", knob, a + w * 0.38, y + 1.02, 0.14, 0.045, { seg: 8 });
  F.box("matte", stone, a, y + h + 0.3, 0.16, [w + 0.7, 0.12, 0.36]);
  if (step) F.box("stone", "#b5ab9a", a, y + 0.06, 0.24, [w + 0.5, 0.12, 0.46]);
  if (light) lantern(F, a + w / 2 + 0.5, y + h - 0.1);
}
/** A lantern on its bracket. */
export function lantern(F, a, y, out = 0.42, { color = "#ffd592", iron = IRON } = {}) {
  F.tube("painted", iron, [[a, y - 0.18, 0.02], [a, y + 0.2, out * 0.6], [a, y + 0.24, out]], 0.018, { n: 8 }), F.box("painted", iron, a, y - 0.12, 0.02, [0.1, 0.24, 0.03]);
  F.turn("painted", iron, a, y, out, [[0.03, 0.2], [0.13, 0.12], [0.15, 0.1], [0.12, 0.1]], { seg: 6 }), F.turn("glow", color, a, y - 0.14, out, [[0, 0], [0.07, 0], [0.105, 0.23], [0, 0.23]], { seg: 6 }), F.turn("painted", iron, a, y - 0.19, out, [[0, 0], [0.08, 0.02], [0.075, 0.06], [0, 0.06]], { seg: 6 });
}
/** Cloth stretched from a wall: striped, scalloped at its hem, on two arms. */
export function awning(F, a, y, w, d, colors = ["#b3262f", "#f4efe4"], { drop = 0.55, hem = 0.24 } = {}) {
  const n = Math.max(5, Math.round(w / 0.3)) | 1;
  for (let i = 0; i < n; i++) {
    const l = a - w / 2 + (i * w) / n, r = l + w / n;
    F.surf("cloth", colors[i % colors.length], (u, v) => { const x = l + (r - l) * u, k = v * 1.18; return k <= 1 ? [x, y - drop * k - 0.05 * Math.sin(k * PI), 0.03 + d * k] : [x, y - drop - (hem * (k - 1)) / 0.18 * (0.62 + 0.38 * Math.sin(u * PI)), 0.03 + d + 0.01 * Math.sin(x * 5)]; }, 3, 6);
  }
  for (const s of [-1, 1]) F.tube("metal", "#8c9296", [[a + s * (w / 2 - 0.06), y - drop * 1.35, 0.02], [a + s * (w / 2 - 0.06), y - drop, 0.03 + d]], 0.018);
}
/** An iron rail: bars between two rails. */
export function rail(F, a0, a1, y, out, h = 0.95, color = IRON, step = 0.13) {
  const L = a1 - a0;
  F.box("painted", color, (a0 + a1) / 2, y + h, out, [L, 0.045, 0.05]), F.box("painted", color, (a0 + a1) / 2, y + 0.08, out, [L, 0.03, 0.03]);
  if (F.D.phone) step *= 2.5;
  for (let i = 0, n = Math.round(L / step); i <= n; i++) F.geo("painted", color, a0 + (L * i) / n, y + h / 2, out, new THREE.CylinderGeometry(0.009, 0.009, h, 5));
}
export function balcony(F, a, y, w, out = 0.8, { stone = STONE, iron = IRON } = {}) {
  F.box("stone", stone, a, y - 0.08, out / 2, [w, 0.16, out]);
  for (const s of [-1, 1]) F.cut("stone", stone, a + s * (w / 2 - 0.25), y - 0.16, 0.02, [[-0.09, 0], [0.09, 0], [0.09, -0.12], [-0.09, -0.36]], out * 0.7);
  rail(F, a - w / 2 + 0.03, a + w / 2 - 0.03, y, out - 0.05, 0.95, iron);
  for (const s of [-1, 1]) F.box("painted", iron, a + s * (w / 2 - 0.03), y + 0.95, out / 2, [0.045, 0.045, out - 0.06]), F.geo("painted", iron, a + s * (w / 2 - 0.03), y + 0.48, out - 0.05, new THREE.CylinderGeometry(0.02, 0.02, 0.98, 6));
}
/** A run of rain pipe from the eaves to the ground. */
export const pipe = (F, a, h, color = "#4a5157") => { F.geo("painted", color, a, h / 2, 0.09, new THREE.CylinderGeometry(0.05, 0.05, h, 8)); for (let y = 1; y < h; y += 2.2) F.box("painted", color, a, y, 0.05, [0.16, 0.05, 0.1]); F.turn("painted", color, a, h, 0.1, [[0, 0], [0.06, 0], [0.13, 0.16], [0.13, 0.24], [0, 0.24]], { seg: 10 }); };
export const cornice = (F, y, color = STONE, { out = 0.32, dentils = true } = {}) => {
  F.box("stone", color, F.L / 2, y - 0.34, 0.05, [F.L + 0.02, 0.1, 0.12]), F.box("stone", color, F.L / 2, y - 0.1, out * 0.4, [F.L + 0.02, 0.16, out * 0.8]), F.box("stone", color, F.L / 2, y + 0.03, out * 0.5, [F.L + 0.02, 0.12, out]);
  if (dentils && !F.D.phone) for (let i = 0, n = Math.round(F.L / 0.42); i < n; i++) F.box("stone", color, ((i + 0.5) * F.L) / n, y - 0.24, 0.1, [0.17, 0.13, 0.16]);
};
/** What the box behind a front must keep clear of: spans [a0, a1] with something else standing against them. */
const clear = (skip, a, w) => !skip.some(([p, q]) => a + w / 2 > p && a - w / 2 < q);

/** A desert town's front: lime wash, wooden lattices, carved doors, beam ends, a stepped parapet. */
export function riad(F, seed = 1, { skip = [], ground = true, top = true, lit = 0 } = {}) {
  const fl = Math.max(1, Math.floor((F.H - 0.6) / 3)), fh = (F.H - 0.5) / fl, n = Math.max(1, Math.round(F.L / 3.3)), bay = F.L / n, blue = pick(["#1f7f86", "#2b6f9e", "#2f7d5b", "#8a4a2a"], seed, 1), cloth = [["#c8553d", "#f1e6cc"], ["#2f6f8f", "#f1e6cc"], ["#d9a12e", "#f5ecd4"], ["#54803a", "#f1e6cc"]][Math.floor(h1(seed, 2) * 4)];
  let doorAt = Math.floor(h1(seed, 3) * n);
  for (let f = 0; f < fl; f++) for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * bay, y = f * fh, k = h1(i + f * 7, seed + 4);
    if (!clear(skip, a, 1.5) && !f) continue;
    if (f === 0) {
      if (!ground) continue;
      if (i === doorAt) { // a carved door in its arch
        ring(F, "stone", "#d9c39a", a, 0, 0.05, 1.3, 2.7, { t: 0.24, d: 0.16, pointed: 0.6 });
        F.cut("wood", blue, a, 0, 0.03, archPts(1.3, 2.7, 0.6), 0.08), F.box("wood", new THREE.Color(blue).multiplyScalar(0.7), a, 1.2, 0.08, [0.05, 2.4, 0.04]);
        if (!F.D.phone) for (const sx of [-0.45, -0.18, 0.18, 0.45]) for (let q = 0; q < 6; q++) F.ball("gold", "#c79a4a", a + sx, 0.35 + q * 0.34, 0.085, 0.032, { seg: 6 });
        lantern(F, a + 1.15, 2.4), F.box("stone", "#c9b28a", a, 0.05, 0.3, [2, 0.1, 0.6]);
      } else if (k < 0.34 && bay > 2.6) { // a shop: its opening in shade, goods hung in it, an awning
        F.geo("matte", "#2a1d14", a, 1.25, 0.015, new THREE.PlaneGeometry(bay * 0.66, 2.3)), F.box("wood", "#6b4527", a, 2.45, 0.05, [bay * 0.72, 0.16, 0.14]);
        for (const s of [-1, 1]) F.box("wood", "#6b4527", a + s * bay * 0.35, 1.25, 0.05, [0.13, 2.5, 0.13]);
        for (let q = 0; q < 5; q++) F.surf("cloth", pick(["#a8322d", "#1f7f86", "#d9a12e", "#6b3f7f", "#e8dcc0", "#2f6f4a"], q, seed + i), (u, v) => [a - bay * 0.28 + q * bay * 0.14 + (u - 0.5) * bay * 0.12, 2.3 - v * (1.1 + 0.4 * h1(q, seed)), 0.09 + 0.03 * Math.sin(v * 7 + u * 4 + q)], 2, 6);
        awning(F, a, 2.95, bay * 0.86, 1.25, cloth);
      } else if (k < 0.8) sash(F, a, 1.05, 0.85, 1.15, { frame: blue, stone: "#dcc9a3", head: false, shutter: null, bars: [3, 4], seed: seed + i, lit });
    } else if (k < 0.2 && bay > 2.4) { // a lattice box hung out over the street
      F.box("wood", "#7a4e2c", a, y + 1.55, 0.36, [1.5, 1.7, 0.72]), F.box("wood", "#5f3b20", a, y + 2.46, 0.4, [1.7, 0.12, 0.86]), F.box("wood", "#5f3b20", a, y + 0.66, 0.4, [1.66, 0.12, 0.82]);
      if (!F.D.phone) for (let q = -5; q <= 5; q++) F.box("wood", "#8f6238", a + q * 0.13, y + 1.7, 0.735, [0.035, 1.2, 0.03]), q % 2 || F.box("wood", "#8f6238", a, y + 1.7 + q * 0.12, 0.74, [1.4, 0.035, 0.03]);
      for (const s of [-1, 1]) F.cut("wood", "#5f3b20", a + s * 0.62, y + 0.6, 0.02, [[-0.05, 0], [0.05, 0], [0.05, -0.1], [-0.05, -0.5]], 0.6);
    } else if (k < 0.78) { // an arched window behind its lattice
      ring(F, "stone", "#dcc9a3", a, y + 0.85, 0.03, 0.8, 1.6, { t: 0.13, d: 0.1, pointed: 0.7 }), F.cut("matte", "#2a1d14", a, y + 0.85, 0.012, archPts(0.8, 1.6, 0.7), 0.02);
      if (!F.D.phone) for (let q = -3; q <= 3; q++) F.box("wood", blue, a + q * 0.115, y + 1.45, 0.05, [0.024, 1.15, 0.024], { r: 0.005 }), F.box("wood", blue, a, y + 1.02 + (q + 3) * 0.15, 0.055, [0.8, 0.024, 0.024], { r: 0.005 });
      F.box("stone", "#dcc9a3", a, y + 0.8, 0.1, [1.15, 0.09, 0.24]);
    } else if (k > 0.93) F.surf("cloth", pick(["#a8322d", "#1f7f86", "#b8792c"], i, seed), (u, v) => [a + (u - 0.5) * 1.1, y + 2.5 - v * 1.9, 0.05 + 0.03 * Math.sin(u * 6 + v * 3)], 5, 6); // (a rug, airing)
  }
  // the roof beams' ends, and the parapet stepped along its top
  for (let i = 0, m = Math.round(F.L / 0.72); i < m; i++) if (!F.D.phone || i % 2) F.tube("wood", "#6e4a2c", [[((i + 0.5) * F.L) / m, F.H - 0.62, 0], [((i + 0.5) * F.L) / m, F.H - 0.62, 0.34]], 0.075, { sides: 7 });
  if (top) for (let i = 0, m = Math.max(2, Math.round(F.L / 1.25)); i < m; i++) { const a = ((i + 0.5) * F.L) / m; F.box("stone", "#dcc6a0", a, F.H + 0.16, -0.17, [0.72, 0.34, 0.34]), F.box("stone", "#dcc6a0", a, F.H + 0.44, -0.17, [0.36, 0.26, 0.34]); }
}

/** An old European town's front: a stone foot, shop or door below, tall sashes with shutters and flowers above, a cornice. */
export function town(F, seed = 1, { skip = [], lit = 0, stone = STONE, shops = true, top = true, ground = true } = {}) {
  const gf = Math.min(3.7, F.H), fl = Math.max(0, Math.floor((F.H - gf - 0.3) / 2.9)), fh = fl ? (F.H - gf - 0.35) / fl : 3, n = Math.max(1, Math.round(F.L / 2.7)), bay = F.L / n, paint = pick(["#2f5a48", "#2c4a68", "#7a2f2f", "#3b3f45", "#5a4630"], seed, 1), sh = pick([null, "#3f6b57", "#4c6a86", "#7d3b33", null, "#6b7355"], seed, 2), blooms = [["#d8394a", "#f3f0ea"], ["#e9b52f", "#d8394a"], ["#8a5fc0", "#f3f0ea"], ["#ef7fae", "#f3f0ea"]][Math.floor(h1(seed, 5) * 4)];
  const at = Math.floor(h1(seed, 3) * n), shop = shops && h1(seed, 4) < 0.62 && F.L > 5;
  F.box("stone", "#a79e8e", F.L / 2, 0.3, 0.03, [F.L, 0.6, 0.1]);
  for (let i = 0; i < n && ground; i++) {
    const a = (i + 0.5) * bay;
    if (!clear(skip, a, 1.6)) continue;
    if (i === at) door(F, a, 1.05, 2.5, { color: paint, stone, light: true });
    else if (shop && Math.abs(i - at) <= 2) { // a shopfront: its big panes, its fascia
      F.geo(lit > 0.3 ? "glow" : "pane", lit > 0.3 ? "#e8a95a" : "#2b3a42", a, 1.55, 0.05, new THREE.PlaneGeometry(bay * 0.8, 1.8)), F.box("wood", paint, a, 0.4, 0.09, [bay * 0.94, 0.62, 0.14]), F.box("wood", paint, a, 2.72, 0.12, [bay, 0.5, 0.2]), F.box("wood", new THREE.Color(paint).multiplyScalar(1.4), a, 2.99, 0.18, [bay, 0.07, 0.34]);
      for (const s of [-1, 0, 1]) F.box("wood", paint, a + s * bay * 0.41, 1.6, 0.09, [s ? 0.12 : 0.05, 1.9, 0.1]);
      if (h1(i, seed + 6) < 0.6) awning(F, a, 3.02, bay * 0.98, 1.05, [paint, "#f1ead9"], { drop: 0.42, hem: 0.2 });
    } else sash(F, a, 1.0, 1.0, 1.6, { stone, seed: seed * 3 + i, lit, shutter: sh && bay > 2.5 ? sh : null });
  }
  if (fl) F.box("stone", stone, F.L / 2, gf - 0.18, 0.08, [F.L + 0.02, 0.16, 0.18]);
  for (let f = 0; f < fl; f++) for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * bay, y = gf + f * fh + 0.62, h = Math.min(1.75, fh - 1.05), id = seed * 7 + f * 11 + i;
    sash(F, a, y, 0.98, h, { stone, seed: id, lit, shutter: sh && bay > 2.3 ? sh : null, box: !F.D.phone && h1(id, 7) < 0.3 ? blooms : null });
    if (f === 0 && fl > 1 && h1(id, 8) < 0.22) balcony(F, a, y - 0.1, Math.min(bay - 0.2, 2), 0.75, { stone });
  }
  if (top) cornice(F, F.H, stone);
  pipe(F, F.L - 0.16, F.H - 0.4);
}

/** A works: brick piers, tall round-headed iron windows, a corbeled head, a painted name gone pale. */
export function works(F, seed = 1, { skip = [], lit = 0, name = null, top = true } = {}) {
  const n = Math.max(1, Math.round(F.L / 4.2)), bay = F.L / n, wh = Math.min(3.4, F.H * 0.56), dark = "#7d4031", sillY = Math.min(1.5, F.H * 0.24);
  for (let i = 0; i <= n; i++) D_laid(F, "brick", i * bay, F.H / 2, 0.1, [0.6, F.H, 0.2]);
  for (const [y, o] of [[F.H - 0.55, 0.1], [F.H - 0.3, 0.2], [F.H - 0.08, 0.3]]) D_laid(F, "brick", F.L / 2, y, o / 2, [F.L, 0.22, o]);
  if (top) F.box("stone", "#a59a88", F.L / 2, F.H + 0.06, -0.1, [F.L + 0.1, 0.13, 0.9]);
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * bay, w = Math.min(1.9, bay - 1.3), id = seed * 5 + i;
    if (!clear(skip, a, w)) continue;
    const glow = lit > h1(id, 2);
    F.cut(glow ? "glow" : "pane", glow ? "#e2a45c" : "#2b363c", a, sillY, 0.02, archPts(w, wh), 0.02), ring(F, "stone", dark, a, sillY, 0.03, w, wh, { t: 0.2, d: 0.12 }), F.box("stone", "#a59a88", a, sillY - 0.07, 0.1, [w + 0.5, 0.13, 0.28]);
    for (let q = 1; q < 4; q++) F.box("painted", IRON, a - w / 2 + (w * q) / 4, sillY + wh * 0.46, 0.05, [0.035, wh * 0.92, 0.035]);
    for (let q = 1; q < 6; q++) F.box("painted", IRON, a, sillY + (wh * q) / 6, 0.05, [w * (q > 4 ? 0.82 : 1), 0.03, 0.03]);
    F.box("stone", "#a59a88", a, sillY + wh + 0.06, 0.08, [0.26, 0.4, 0.2]);
  }
  pipe(F, bay * 0.5 < 1 ? 0.4 : 0.42, F.H - 0.6, "#3d4347");
  if (name) F.sign(F.L / 2, F.H - 1.15, 0.03, [Math.min(F.L * 0.7, 12), 1.1], (g, w, h) => { (g.font = `900 ${h * 0.74}px system-ui, sans-serif`), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.fillStyle = "rgba(238,229,208,0.72)"), g.fillText(name, w / 2, h * 0.54, w * 0.96), (g.globalCompositeOperation = "destination-out"); for (let k = 0; k < 900; k++) (g.fillStyle = `rgba(0,0,0,${0.3 + 0.6 * h1(k, 3)})`), g.fillRect(h1(k, 1) * w, h1(k, 2) * h, 1 + h1(k, 4) * 7, 1 + h1(k, 5) * 3); });
}
const D_laid = (F, mat, a, y, out, [w, h, d]) => F.D.laid(mat, new THREE.BoxGeometry(w, h, d), F.at(a, y, out), [0, F.ry, 0]);
export { D_laid as laidOn };

/** A pitched roof over a box: gable (ends open to a wall of their own) or hipped, its ridge along x or z; it hangs over by `ov`. */
export function roofOver(D, [x0, z0, x1, z1], y, rise, { mat = "terracotta", hip = 0, ov = 0.4, along = null, gable = "plaster", trim = "#e9e4d8", t = 0.16, ridge = "#9c5236" } = {}) {
  const w = x1 - x0, d = z1 - z0, alongX = along ? along === "x" : w >= d, L = (alongX ? w : d) / 2, H = (alongX ? d : w) / 2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, k = hip ? Math.min(L - 0.05, H * hip) : 0, drop = (rise * ov) / H, turn = alongX ? 0 : PI / 2, lo = L + (hip ? ov : ov), P = (pts) => { const g = new THREE.BufferGeometry(), v = []; for (const q of pts) for (const i of q.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) v.push(...q[i]); g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)), g.computeVertexNormals(); return g; };
  const e = -drop, a = H + ov, r = L - k + (hip ? 0 : ov), S = [];
  for (const s of [1, -1]) { const q = [[-lo, e, s * a], [lo, e, s * a], [r, rise, 0], [-r, rise, 0]]; S.push(s > 0 ? q : q.reverse()); }
  if (hip) for (const s of [1, -1]) { const q = [[s * lo, e, a], [s * lo, e, -a], [s * r, rise, 0]]; S.push(s > 0 ? q : q.reverse()); }
  const top = P(S.map((q) => q.map(([x, h, z]) => [x, h + t, z]))), under = P(S.map((q) => [...q].reverse()));
  D.laid(mat, top, [cx, y, cz], [0, turn, 0]), D.put("matte", "#8a7860", under, [cx, y, cz], [0, turn, 0]);
  const at = (x, h, z) => (alongX ? [cx + x, y + h, cz + z] : [cx + z, y + h, cz - x]);
  for (const s of [1, -1]) { // fascias, and the rake at a gable's end
    D.box("painted", trim, at(0, e + t / 2, s * a), alongX ? [lo * 2, t + 0.08, 0.05] : [0.05, t + 0.08, lo * 2], { r: 0.012, seg: 1 }), D.tube("painted", "#8f969b", [at(-lo, e + 0.03, s * (a + 0.07)), at(lo, e + 0.03, s * (a + 0.07))], 0.065);
    if (!hip) for (const u of [1, -1]) { const len = Math.hypot(a, rise - e), g = new THREE.BoxGeometry(0.06, t + 0.1, len).rotateX(-s * Math.atan2(rise - e, a) * -1); D.put("painted", trim, g, at(u * (L + ov), (rise + e) / 2 + t / 2, (s * a) / 2), [0, turn, 0]); }
  }
  if (!hip) for (const u of [1, -1]) D.laid(gable, P([u > 0 ? [[u * L, 0, H], [u * L, 0, -H], [u * L, rise, 0]] : [[u * L, 0, -H], [u * L, 0, H], [u * L, rise, 0]]]), [cx, y, cz], [0, turn, 0]);
  D.tube("stone", ridge, [at(-r, rise + t, 0), at(r, rise + t, 0)], 0.11, { sides: 8 });
  if (hip) for (const s of [1, -1]) for (const q of [1, -1]) D.tube("stone", ridge, [at(s * lo, e + t, q * a), at(s * r, rise + t, 0)], 0.09, { sides: 6 });
}
/** A roof's own age: a tone for its tiles, or slate-gray ones. */
export const aged = (s) => `terracotta@${["#95553d", "#6b737c", "#8e4d38", "#5c666f", "#97624a"][Math.floor(h1(s, 77) * 5) % 5]}`;
export const VERDIGRIS = "copper@#5f9f8c";
/** A chimney stack with its pots. */
export const chimney = (D, x, z, y, h = 1.8, w = 0.9, d = 0.6, mat = "brick") => { D.laid(mat, new THREE.BoxGeometry(w, h, d), [x, y + h / 2, z]), D.box("stone", "#a59a88", [x, y + h + 0.05, z], [w + 0.16, 0.12, d + 0.16], { r: 0.02, seg: 1 }); for (const s of [-0.24, 0.24]) D.turn("stone", "#a8573a", [x + s * w, y + h + 0.1, z], [[0.13, 0], [0.11, 0.1], [0.1, 0.42], [0.13, 0.46], [0.09, 0.46], [0.08, 0.2]], { seg: 10 }); };

/** Is a box part of the map's edge wall? */
export const isEdge = (def) => { const [w, d] = def.size; return (b) => b[0] >= w / 2 - 0.01 || b[2] <= -w / 2 + 0.01 || b[1] >= d / 2 - 0.01 || b[3] <= -d / 2 + 0.01; };
/**
 * Houses along an edge of the map ("N" the wall at −z, "S" +z, "W" −x, "E" +x), their fronts on its line, facing in: each
 * w[0] … w[1] wide and h[0] … h[1] tall. look(F, seed, lot) dresses each; roof(lot box, seed) tops it. (A house at a time: yield* row(…).) gap: places along it left open.
 */
export function* row(D, side, { w = [8, 13], h = [9, 13], mats = ["plaster"], deep = 9, look = null, roof = null, seed = 1, from = null, to = null, back = 0, off = 0 }) {
  const [W, Z] = D.def.size, len = side === "N" || side === "S" ? W : Z, a0 = from ?? -len / 2 - 3, a1 = to ?? len / 2 + 3, lots = [];
  for (let a = a0, i = 0; a < a1 - 0.5; i++) {
    let q = w[0] + (w[1] - w[0]) * h1(i, seed);
    if (a1 - a - q < w[0] * 0.7) q = a1 - a;
    const tall = h[0] + (h[1] - h[0]) * h1(i, seed + 1), set = back * h1(i, seed + 3), X = W / 2 + off, Y = Z / 2 + off, b = { N: [a, -Y - deep, a + q, -Y - set], S: [a, Y + set, a + q, Y + deep], W: [-X - deep, a, -X - set, a + q], E: [X + set, a, X + deep, a + q] }[side];
    yield;
    const box = [...b, 0, tall], mat = mats[Math.floor(h1(i, seed + 2) * mats.length)];
    D.def.boxes.push([...box, MATS.indexOf(mat)]);
    const F = front(D, box, { N: "z1", S: "z0", W: "x1", E: "x0" }[side]);
    look?.(F, seed * 31 + i, box), roof?.(box, seed * 31 + i, mat), lots.push(box), (a += q);
  }
  return lots;
}
/**
 * A long block of the layout as the houses it would be: its box left out, and in its size lots w[0] … w[1] wide, each of its
 * own wall and height (never under the block's), look(F, seed, side) on the sides named, its own roof.
 */
export function* terrace(D, b, sides, { w = [7, 10], mats = ["plaster"], up = 1.4, look = null, roof = null, seed = 1, y0 = b[4] } = {}) {
  D.skip({ box: (q) => q === b });
  const ax = b[2] - b[0] > b[3] - b[1], a0 = ax ? b[0] : b[1], L = ax ? b[2] - b[0] : b[3] - b[1], n = Math.max(1, Math.round((L * 2) / (w[0] + w[1]))), cuts = Array.from({ length: n + 1 }, (_, i) => a0 + (L * (i + (i && i < n ? (h1(i, seed) - 0.5) * 0.4 : 0))) / n);
  for (let i = 0; i < n; i++) {
    yield;
    const [p, q] = [cuts[i], cuts[i + 1]], tall = b[5] + up * h1(i, seed + 1), mat = mats[Math.floor(h1(i, seed + 2) * mats.length) % mats.length], box = [...(ax ? [p, b[1], q, b[3]] : [b[0], p, b[2], q]), y0, tall];
    D.def.boxes.push([...box, MATS.indexOf(mat)]);
    for (const s of sides) if (ax ? s[0] === "z" || (s === "x0" && !i) || (s === "x1" && i === n - 1) : s[0] === "x" || (s === "z0" && !i) || (s === "z1" && i === n - 1)) look?.(front(D, box, s), seed * 13 + i, s);
    roof?.(box, seed * 13 + i, mat);
  }
}
/** Windows on a wall seen only from afar: dark glass in pale frames, floor by floor. */
export function farWindows(F, seed = 1, { lit = 0, from = 0, color = "#e6dfd0" } = {}) {
  const n = Math.max(1, Math.round(F.L / 2.7)), fl = Math.max(1, Math.floor(F.H / 3));
  for (let f = from; f < fl; f++) for (let i = 0; i < n; i++) { const a = ((i + 0.5) * F.L) / n, y = f * 3 + 1.9, on = lit > h1(i + f * 9, seed); F.geo("painted", color, a, y, 0.02, new THREE.PlaneGeometry(1.2, 1.8)), F.geo(on ? "glow" : "pane", on ? "#ffcf8a" : DARKGLASS, a, y, 0.04, new THREE.PlaneGeometry(0.95, 1.55)), F.box("painted", color, a, y, 0.05, [0.05, 1.55, 0.03]); }
}
/** A string of lights or flags from one place to another. */
export function strung(D, a, b, { kind = "bulbs", sag = 0.6, n = 12, colors = ["#ffd89a"] } = {}) {
  rope(D, a, b, sag, 0.012, "#2c2a28");
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    if (kind === "bulbs") D.ball("glow", colors[i % colors.length], [p[0], p[1] - 0.09, p[2]], 0.055, { seg: 7 }), D.turn("painted", "#2c2a28", [p[0], p[1] - 0.05, p[2]], [[0.03, 0], [0.025, 0.05], [0, 0.05]], { seg: 6 });
    else surf(D, "cloth", colors[i % colors.length], (u, v) => { const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, s = ((u - 0.5) * (kind === "wash" ? 0.8 : 0.5 * (1 - v))); return [p[0] + ((b[0] - a[0]) / l) * s + 0.05 * Math.sin(v * 3 + i), p[1] - v * (kind === "wash" ? 0.8 + 0.5 * h1(i, 3) : 0.5), p[2] + ((b[2] - a[2]) / l) * s + 0.05 * Math.sin(v * 2 + u * 3 + i)]; }, kind === "wash" ? 4 : 2, 4);
  }
}
