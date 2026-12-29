// A car's inside, built from its spec (cabins.js) to fit its own body (model.js bodyShape): the dash under its windshield,
// its doors under its windows, its roof under its roof. The driver sits on the left (+x), looks along +z, y up: the car
// model's own frame. Everything solid is one mesh (cabinkit.js), but for what moves: the wheel, the lever, your hands.
import * as THREE from "three";
import { bar, createKit, facing, knob, outline, placed, rbox, ringOf, setCoarse, skinOver, slab, turned } from "./cabinkit.js";
import { bodyShape } from "./model.js";
import { clamp01, lerp, smooth, smoothT } from "../../helpers.js";

/** How far out over the bonnet the black strip under the windshield goes (m): the nose begins there, cut clean (cockpit.js). */
export const COWL = 0.024;
const bell = (x) => Math.exp(-x * x);
/** Where things are in a car's cabin: the driver's eyes, the windshield's foot and top, the doors, the wheel. */
export function frameOf(S, md) {
  const B = bodyShape(S, md), z = (u) => B.zOf(lerp(B.c0, B.c1, u)), cz = z(1), cy = B.top(B.c1), stz = z(1 - B.screenU), rbz = z(B.rearU), bz = z(0);
  const uOf = (q) => clamp01((B.tOf(q) - B.c0) / (B.c1 - B.c0)), hw = (q) => B.ghW(lerp(B.c0, B.c1, uOf(q)), uOf(q))[0] - 0.012;
  const ez = Math.min(stz - 0.27, cz - 0.84), ey = B.open ? cy + 0.2 : Math.min(B.H - 0.145, cy + 0.205), ex = Math.min(0.37, B.ghW(B.c1, 0.6)[1] - 0.16);
  const sill = (q) => (B.open ? B.shoulder(B.tOf(q)) + 0.005 : B.top(Math.max(B.c0, Math.min(B.c1, B.tOf(q)))) - 0.012);
  /** The greenhouse's section at u (0 its back … 1 the windshield's foot): its foot and roof half-widths and heights. */
  const ring = (u) => { const t = lerp(B.c0, B.c1, u), base = B.top(t) - 0.015, [wb, wt] = B.ghW(t, u); return { z: B.zOf(t), wb, wt, base, y1: Math.max(base + 0.02, B.roofAt(u)) }; };
  return { S, B, z, cz, cy, stz, rbz, bz, ex, ey, ez, hw, sill, ring, uOf, H: B.H, fe: B.fe, lip: Math.min(0.67, cz - ez - 0.12) };
}
/** A frame facing the driver: at (right, up, ahead) of the eyes, leaning back by tilt, turned toward the driver. Its x is your right, its z comes at you. */
export const seen = (F, [r, u, a], tilt = 0, turn = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-tilt, Math.PI - turn, 0, "YXZ")).setPosition(F.ex - r, F.ey + u, F.ez + a);
export const WHEEL = { at: [0, -0.275, 0.47], tilt: 0.38 };

/** Knobs, buttons, switches, vents …, on a frame's face: [[kind, x, y, …]]. */
function fittings(K, C, frame, items, low) {
  const M = C.mats, n = low ? 8 : 18, on = (x, y, z = 0, r = 0) => frame.clone().multiply(placed([x, y, z], [0, 0, r]));
  const kinds = {
    knob: (x, y, r = 0.014, h = 0.014, mat = M.metal, dot = null) => { K.add(knob(r, h, n), mat, on(x, y)), low || K.add(ringOf(r * 1.16, 0.0012, n, 5), M.metal, on(x, y, 0.001)); if (dot) K.add(rbox(0.002, r * 0.5, 0.0012, 0.0005, 1), dot, on(x, y + r * 0.6, h)); },
    btn: (x, y, w = 0.016, h = 0.01, mat = M.hard, mark = null) => { K.add(rbox(w, h, 0.006, 0.002, low ? 1 : 2), mat, on(x, y, 0.002)); if (mark) K.add(rbox(w * 0.45, 0.0014, 0.0006, 0.0003, 1), [mark, "glow"], on(x, y, 0.0056)); },
    dot: (x, y, r, mat, h = 0.006) => K.add(knob(r, h, n, 0.35), mat, on(x, y)),
    toggle: (x, y, mat = M.metal, tip = null, guard = null) => { K.add(knob(0.0062, 0.004, 8), M.metal, on(x, y)), K.add(turned([[0, 0], [0.0018, 0], [0.0028, 0.015], [0.002, 0.018], [0, 0.018]], 7).rotateX(0.5).rotateX(Math.PI / 2 - 0.9), tip ?? mat, on(x, y, 0.003)); if (guard) for (const s of [-1, 1]) K.add(bar([[s * 0.009, -0.012, 0], [s * 0.009, -0.006, 0.018], [s * 0.009, 0.008, 0.018], [s * 0.009, 0.012, 0]], 0.0016, 0.0016, { seg: 8, rad: 5 }), guard, on(x, y)); },
    flip: (x, y, color = "#d8202a") => { K.add(rbox(0.026, 0.036, 0.004, 0.002, 1), M.hard, on(x, y)), K.add(rbox(0.018, 0.03, 0.008, 0.002, 2), [color, "plain", 0.35], frame.clone().multiply(placed([x, y + 0.012, 0.012], [-0.7, 0, 0]))), K.add(knob(0.0065, 0.008, 10), [color, "glow"], on(x, y - 0.006)); },
    vent: (x, y, w = 0.07, h = 0.036, kind = "slats", ring = M.metal) => {
      if (kind === "round" || kind === "jet") {
        K.add(ringOf(w, w * 0.13, low ? 14 : 30, low ? 5 : 9), ring, on(x, y, 0.004)), K.add(new THREE.CircleGeometry(w * 0.95, n), ["#050607", "plain", 0.9], on(x, y, 0.0005), 0.5);
        const f = kind === "jet" ? 9 : 5;
        for (let i = 0; i < f; i++) kind === "jet" ? K.add(rbox(w * 0.86, 0.0022, 0.012, 0.0008, 1).translate(w * 0.46, 0, 0).rotateZ((i / f) * Math.PI * 2), M.hard, on(x, y, 0.004)) : K.add(rbox(w * 1.8 * Math.sqrt(1 - ((i - 2) / 2.7) ** 2), 0.0024, 0.012, 0.0008, 1).rotateX(0.35), M.hard, on(x, y + (i - 2) * w * 0.34, 0.004));
        K.add(knob(w * 0.24, 0.011, n), ring, on(x, y, 0.002));
        return;
      }
      const hex = kind === "hex" ? [[-0.5, 0], [-0.34, 0.5], [0.34, 0.5], [0.5, 0], [0.34, -0.5], [-0.34, -0.5]].map(([a, b]) => [a * w, b * h]) : outline(w, h, Math.min(w, h) * (kind === "slot" ? 0.48 : 0.2), low ? 2 : 4), big = hex.map(([a, b]) => [a * (1 + 0.012 / w), b * (1 + 0.012 / h)]);
      const rim = skinOver([big, big, hex, hex].map((r, i) => r.map(([a, b]) => [a, b, [-0.004, 0.005, 0.006, -0.02][i]])), { ring: true });
      K.add(facing(rim, [0, 0, 1]), ring, on(x, y)), K.add(slab(hex, 0.002, 0.0005, 1), ["#050607", "plain", 0.9], on(x, y, -0.016), 0.4);
      const f = kind === "slot" ? 2 : 4;
      for (let i = 0; i < f; i++) { const v = ((i + 0.5) / f - 0.5) * h, k = kind === "hex" ? 0.5 + (0.5 - Math.abs(v) / h) * 0.9 : 0.96; K.add(rbox(w * k, 0.0022, 0.014, 0.0008, 1).rotateX(0.3), M.hard, on(x, y + v, -0.004)); }
      K.add(rbox(0.007, h * 0.5, 0.004, 0.001, 1), ring, on(x + w * 0.18, y, 0.004));
    },
    plate: (x, y, w, h, mat, r = 0.008, d = 0.006, turn = 0) => K.add(rbox(w, h, d, r, low ? 1 : 3), mat, on(x, y, -d / 2 + 0.001, turn)),
    hexplate: (x, y, w, h, mat, d = 0.01, cut = 0.24) => K.add(slab([[-0.5, -0.5 + cut], [-0.5, 0.5 - cut], [-0.5 + cut * 0.7, 0.5], [0.5 - cut * 0.7, 0.5], [0.5, 0.5 - cut], [0.5, -0.5 + cut], [0.5 - cut * 0.7, -0.5], [-0.5 + cut * 0.7, -0.5]].map(([a, b]) => [a * w, b * h]), d, 0.0025, 1), mat, on(x, y, -d / 2 + 0.001)),
    glow: (x, y, w, h, color, turn = 0) => K.add(rbox(w, h, 0.002, 0.0008, 1), [color, "glow"], on(x, y, 0.0015, turn)),
    screw: (x, y, r = 0.0042) => { K.add(knob(r, 0.0022, 8), M.metal, on(x, y)); if (!low) K.add(rbox(r * 1.3, 0.0009, 0.0005, 0.0002, 1), ["#101216", "plain", 0.8], on(x, y, 0.0022, x * 90)); },
    tag: (x, y, w, h, color) => K.add(rbox(w, h, 0.0012, 0.0005, 1), [color, "plain", 0.7], on(x, y, 0.0006)),
    grille: (x, y, r, mat = M.metal) => { K.add(ringOf(r, 0.003, n * 2, 6), mat, on(x, y, 0.002)), K.add(new THREE.CircleGeometry(r, n * 2), ["#1a1c20", "perforated", 0.5, 0.3], on(x, y, 0.001)); },
  };
  for (const [kind, ...o] of items) kinds[kind](...o);
}

/** The hood over a panel w × h: an outline that runs from its left foot over its top to its right one, made deep. */
function hood(K, frame, kind, w, h, mat, C, low) {
  const m = 0.012, W = w / 2 + m, T = h / 2 + m, foot = -h / 2 - 0.004;
  const paths = {
    arch: [[-W - 0.004, foot], [-W, T * 0.3], [-W * 0.72, T * 0.94], [0, T * 1.12], [W * 0.72, T * 0.94], [W, T * 0.3], [W + 0.004, foot]],
    twin: [[-W, foot], [-W, T * 0.4], [-W * 0.76, T * 1.02], [-W * 0.42, T * 1.1], [-W * 0.08, T * 0.8], [W * 0.08, T * 0.8], [W * 0.42, T * 1.1], [W * 0.76, T * 1.02], [W, T * 0.4], [W, foot]],
    hex: [[-W * 0.84, foot], [-W * 1.04, 0], [-W * 0.74, T], [W * 0.74, T], [W * 1.04, 0], [W * 0.84, foot]],
    slab: [[-W, foot], [-W, T * 0.9], [-W + 0.012, T + 0.002], [W - 0.012, T + 0.002], [W, T * 0.9], [W, foot]],
    brow: [[-W - 0.03, T * 0.45], [-W * 0.7, T * 0.98], [0, T * 1.1], [W * 0.7, T * 0.98], [W + 0.03, T * 0.45]],
  }, P = paths[kind];
  if (!P) return;
  const sharp = kind === "hex" || kind === "slab", curve = new THREE.CatmullRomCurve3(P.map(([x, y]) => new THREE.Vector3(x, y, 0))), n = low ? 14 : 40;
  const pts = sharp ? P.map(([x, y]) => new THREE.Vector3(x, y, 0)) : curve.getPoints(n), rows = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, k = sharp ? 1.12 : 1;
    // (further out over the top than at its feet: it shades the glass)
    const out = 0.05 + 0.035 * smoothT(clamp01((p.y - foot) / (T - foot)));
    return [[0, -0.05], [0, out * 0.6], [0.001, out - 0.003], [0.005, out], [0.012, out - 0.001], [0.016, out - 0.007], [0.021, out * 0.4], [0.026, -0.05]].map(([o, z]) => [p.x + nx * o * k, p.y + ny * o * k, z]);
  });
  const g = facing(skinOver(rows, { ring: true, caps: true }));
  K.add(sharp ? flat(g) : g, mat, frame);
  if (C.stitch && !low) K.stitch(pts.filter((_, i) => sharp || i % 3 === 0).map((p, i, all) => { const a = all[Math.max(0, i - 1)], b = all[Math.min(all.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return new THREE.Vector3(p.x - ((b.y - a.y) / l) * 0.02, p.y + ((b.x - a.x) / l) * 0.02, 0.045).applyMatrix4(frame).toArray(); }), C.stitch, [0, 1, -0.5]);
}
/** Each face its own flat shade: an angular car's facets. */
const flat = (g) => { const f = g.toNonIndexed(); return f.computeVertexNormals(), f; };

/** The wheel, in its own frame (x to your right, z at you): its rim by shape, its spokes, hub and buttons. */
function buildWheel(F, C, low) {
  const K = createKit(() => 0.85), w = C.wheel, M = C.mats, R = w.r ?? 0.172, dish = w.dish ?? 0.03, half = [R, R * (w.flat ?? 0.8)];
  const at = (a) => {
    const c = Math.cos(a), s = Math.sin(a);
    if (w.shape === "box" || w.shape === "yoke" || w.shape === "gt") { const p = w.shape === "gt" ? 3.4 : 4, q = (Math.abs(c / half[0]) ** p + Math.abs(s / half[1]) ** p) ** (-1 / p); return [c * q, s * q]; }
    let r = R;
    const cut = (deep) => { const l = (R * deep) / Math.max(0.05, Math.abs(s)), d = 0.012; r = (r + l - Math.sqrt((r - l) ** 2 + d * d)) / 2 + 0.002; };
    if (s < 0 && w.shape !== "round") cut(w.flat ?? 0.8);
    if (s > 0 && w.shape === "both") cut(w.top ?? 0.88);
    return [c * r, s * r];
  };
  const deg = Math.PI / 180, thick = w.thick ?? 1, grip = (a) => { const d = Math.min(Math.abs(Math.atan2(Math.sin(a - 12 * deg), Math.cos(a - 12 * deg))), Math.abs(Math.atan2(Math.sin(a - 168 * deg), Math.cos(a - 168 * deg)))); return thick * (1 + 0.16 * (1 - smooth(0.25, 0.6, d))); };
  const arcs = w.arcs ?? [[-90, 270, M.rim]];
  for (const [a0, a1, mat] of arcs) {
    const whole = a1 - a0 >= 359, n = Math.max(8, Math.round(((a1 - a0) / 360) * (low ? 30 : 72))), pts = Array.from({ length: whole ? n : n + 1 }, (_, i) => { const [x, y] = at(lerp(a0, a1, i / n) * deg); return [x, y, 0]; });
    K.add(bar(pts, (k) => { const g = grip(lerp(a0, a1, k) * deg); return [0.0142 * g, 0.0168 * g]; }, 0, { seg: n, rad: low ? 7 : 14, closed: whole }), mat);
    // (its seam: stitched round the inside)
    if (C.stitch && !low && !w.bare) K.stitch(Array.from({ length: n + 1 }, (_, i) => { const a = lerp(a0, a1, i / n) * deg, [x, y] = at(a), l = Math.hypot(x, y), q = 1 - (0.0118 * grip(a)) / l; return [x * q, y * q, 0.0108 * grip(a)]; }), C.stitch, [0, 0, 1], { step: 0.0075, long: 0.0048 });
  }
  if (w.mark) for (const s of [-1, 1]) K.add(bar([88, 92].map((a) => { const [x, y] = at((a + s * 0.0) * deg); return [x, y, 0]; }), 0.0152 * thick, 0.0178 * thick, { seg: 2, rad: low ? 7 : 14 }), w.mark);
  for (const [a, wide, mat = M.metal, holes = 0, split = 0] of w.spokes) {
    const [x, y] = at(a * deg), l = Math.hypot(x, y), ux = x / l, uy = y / l;
    for (const s of split ? [-1, 1] : [0]) {
      const ox = -uy * s * split, oy = ux * s * split;
      K.add(bar([0.03, l * 0.45, l * 0.8, l - 0.004].map((d, i) => [ux * d + ox * (1 - i * 0.12), uy * d + oy * (1 - i * 0.12), -dish * [1, 0.92, 0.45, 0.05][i]]), (k) => [(wide / 2) * (1 - 0.3 * Math.sin(k * Math.PI)), 0.0042], 0, { seg: low ? 5 : 12, rad: low ? 8 : 12, power: 2 }), mat);
      for (let i = 0; i < holes; i++) { const d = l * (0.42 + i * 0.15); K.add(knob(wide * 0.2, 0.0012, low ? 7 : 12), ["#07080a", "plain", 0.9], placed([ux * d + ox, uy * d + oy, -dish * (i ? 0.75 - i * 0.2 : 0.9) + 0.0044])); }
    }
  }
  const [hw, hh, hr] = w.hub ?? [0.1, 0.08, 0.03], front = -dish + 0.012;
  K.add(w.hex ? slab([[-0.5, 0.18], [-0.3, 0.5], [0.3, 0.5], [0.5, 0.18], [0.3, -0.5], [-0.3, -0.5]].map(([a, b]) => [a * hw, b * hh]), 0.034, 0.004) : rbox(hw, hh, 0.034, hr, low ? 2 : 5), w.pad ?? M.hard, placed([0, w.hubY ?? 0, front - 0.017]));
  if (C.stitch && !w.hex && !low && !w.plain) K.stitch(outline(hw * 0.86, hh * 0.84, hr * 0.8, 3).concat([outline(hw * 0.86, hh * 0.84, hr * 0.8, 3)[0]]).map(([a, b]) => [a, b + (w.hubY ?? 0), front]), C.stitch, [0, 0, 1]);
  // Send's own mark: a small rocket in a ring
  if (!w.screen) { const m = w.emblem ?? 0.013; K.add(ringOf(m, m * 0.14, low ? 12 : 26, 6), M.metal, placed([0, w.hubY ?? 0, front + 0.001])), K.add(slab([[0, 0.8], [0.26, 0.3], [0.24, -0.3], [0.5, -0.66], [0.16, -0.5], [-0.16, -0.5], [-0.5, -0.66], [-0.24, -0.3], [-0.26, 0.3]].map(([a, b]) => [a * m, b * m]), 0.0022, 0.0006, 1), [F.S.accent, "plain", 0.3, 0.2], placed([0, w.hubY ?? 0, front + 0.001], [0, 0, -0.5])); }
  if (w.fit) fittings(K, C, placed([0, w.hubY ?? 0, front]), w.fit, low);
  // the shift paddles behind it
  if (w.paddles) for (const s of [-1, 1]) K.add(slab([[0.052, -0.012], [0.118, -0.03], [0.136, 0.0], [0.13, 0.062], [0.108, 0.07], [0.09, 0.024], [0.054, 0.014]].map(([a, b]) => [a * s * (R / 0.172), b]), 0.0036, 0.0012, 1), w.paddles, placed([0, 0, -dish - 0.012]));
  return { K, at: (a) => at(a * deg), R };
}

/** The whole inside: { F, parts: { cabin, wheel, lever }, panels, wheelAt, grips, leverAt, glass, side }: geometries, and where they go. */
export function buildCabin(S, C, md, { low = false } = {}) {
  setCoarse(low);
  try { return cabinOf(S, C, md, low); } finally { setCoarse(false); }
}
function cabinOf(S, C, md, low) {
  const F = frameOf(S, md), { B, cz, cy, ex, ey, ez, stz, rbz, hw, sill, ring, uOf } = F, M = C.mats, q = low ? 0.5 : 1, N = (n) => Math.max(3, Math.round(n * q));
  const sky = (x, y, z, nx, ny) => {
    const h = smoothT(clamp01((y - 0.2) / (cy - 0.24))), up = 0.5 + 0.5 * ny, over = y > cy + 0.06 && ny < -0.3 && !B.open ? 0.62 : 1;
    return clamp01((0.1 + 0.72 * h) * (0.42 + 0.68 * up) * (z < ez - 0.1 && !B.open ? 0.78 : 1) * over + (y > cy - 0.05 && z > ez + 0.2 ? 0.14 : 0));
  };
  const K = createKit(sky), V = (r, u, a) => [ex - r, ey + u, ez + a], eye = [ex, ey, ez], lip = ez + F.lip;

  // --- the dash: a pad from the windshield's foot to its lip, a band of trim under it, the knees' side below --------------------
  const D = { band: 0.034, wrap: 0.05, crest: 0, drop: 0.012, low: 0.25, face: 0.05, ...C.dash }, nx = D.sharp ? 10 : N(34);
  const lipZ = (a) => lip - D.wrap * Math.abs(a) ** 3 + (D.scoop ?? 0) * bell((a * hw(lip) + ex) / 0.24), topY = (x) => cy - 0.014 + D.crest * bell((x - ex) / 0.2) + (D.twin ?? 0) * bell((x + ex) / 0.2) - D.drop * smooth(0.12, -0.3, x) + (D.spine ?? 0) * bell(x / 0.09);
  const rowsUp = [], rowsBand = [], rowsLow = [], lipPts = [];
  for (let i = 0; i <= nx; i++) {
    const a = (i / nx) * 2 - 1, zl = lipZ(a), W = (z) => a * (hw(Math.min(z, cz)) + 0.01), y = topY(W(zl)), x = W(zl);
    const up = [];
    for (const k of D.sharp ? [0, 0.45, 0.92, 1] : [0, 0.12, 0.3, 0.5, 0.7, 0.86, 0.95, 1]) { const z = lerp(cz + 0.004, zl, k); up.push([W(z), lerp(cy - 0.03, y, smoothT(Math.min(1, k * 1.7))) - 0.01 * k ** 8, z]); }
    up.push([x, y - 0.018, zl - 0.004], [x, y - 0.024, zl + 0.004]);
    const y1 = y - 0.024, y2 = y1 - D.band, y3 = Math.min(y2 - 0.05, cy - D.low);
    rowsUp.push(up), lipPts.push([x, y - 0.006, zl + 0.018]);
    rowsBand.push([[x, y1 + 0.002, zl + 0.004], [x, y1 - 0.001, zl - 0.001], [x, lerp(y1, y2, 0.5), zl - 0.002], [x, y2 + 0.001, zl + 0.002], [x, y2 - 0.002, zl + 0.008]]);
    rowsLow.push([[x, y2, zl + 0.008], [x, y2 - 0.014, zl + 0.004], [x, lerp(y2, y3, 0.55), zl + D.face * 0.7], [x, y3, zl + D.face + 0.05], [x, y3 - 0.02, zl + D.face + 0.12], [x, y3 - 0.02, Math.min(cz + 0.1, zl + 0.34)], [x, 0.18, Math.min(cz + 0.16, zl + 0.4)]]);
  }
  const put = (rows, mat) => { const g = facing(skinOver(rows), eye); K.add(D.sharp ? flat(g) : g, mat); };
  put(rowsUp, M.pad), put(rowsBand, M.trim), put(rowsLow, M.lower);
  if (C.stitch) K.stitch(lipPts, C.stitch, [0, 1, -0.4], { step: low ? 0.02 : 0.0085 });
  if (D.line) K.add(facing(skinOver(rowsBand.map((r) => [[r[4][0], r[4][1] + 0.0035, r[4][2] - 0.008], [r[4][0], r[4][1] - 0.0005, r[4][2] - 0.007]])), eye), [D.line === true ? S.accent : D.line, "glow"]);
  // (the cowl: a black strip under the windshield, from the dash out over where the bonnet begins and along to the doors)
  const skinY = (z, x) => { const h = B.half2(B.tOf(z)); for (let i = h.length - 2; i >= 0; i--) if (h[i][0] >= x) return lerp(h[i + 1][1], h[i][1], clamp01((x - h[i + 1][0]) / (h[i][0] - h[i + 1][0] || 1))); return B.shoulder(B.tOf(z)); };
  const out = ring(1).wb + 0.035, cowl = ["#0d0e10", "grain", 0.8], nc = low ? 8 : 20;
  K.add(facing(skinOver(Array.from({ length: nc + 1 }, (_, i) => { const x = ((i / nc) * 2 - 1) * out, y = (z, up) => [x, skinY(z, Math.abs(x)) + up, z]; return [[x, Math.min(cy - 0.03, skinY(cz, Math.abs(x)) - 0.01), cz - 0.045], y(cz - 0.018, 0.005), y(cz + 0.012, 0.006), y(cz + COWL + 0.006, 0.005), y(cz + COWL + 0.009, -0.014)]; })), eye), cowl);
  for (const s of [-1, 1]) {
    const zs = Array.from({ length: low ? 4 : 9 }, (_, i, a) => lerp(lip + 0.02, cz + 0.02, i / 8 * (low ? 8 / 3 : 1)));
    K.add(facing(skinOver(zs.map((z) => [[hw(z) - 0.02, 0.004], [ring(uOf(z)).wb + 0.012, 0.009], [ring(uOf(z)).wb + 0.05, 0.007]].map(([x, up]) => [s * x, skinY(z, x) + up, z]))), eye), cowl);
    // (the footwell's side, on from the door)
    K.add(facing(skinOver([lip + 0.06, lerp(lip, cz, 0.6), cz + 0.14].map((z) => [cy - 0.04, 0.45, 0.15].map((y) => [s * (hw(Math.min(z, cz)) - 0.006), y, z]))), eye), M.lower);
  }
  K.add(facing(skinOver([-1, 0, 1].map((a) => [cy - 0.06, 0.15].map((y) => [a * hw(cz), y, cz + 0.135]))), eye), M.floor);

  // --- the gauges' panels, in their housings; vents, switches, whatever else the dash carries -----------------------------------
  const panels = C.panels.map((p) => ({ ...p, m: p.wheel ? null : seen(F, [p.at[0], p.at[1], F.lip + p.at[2]], p.tilt ?? 0.3, p.turn ?? 0) }));
  for (const p of panels) {
    if (!p.m) continue;
    const h = p.house ?? "frame";
    if (h === "frame" || h === "glass") K.add(slab(outline(p.w + (h === "glass" ? 0.008 : 0.018), p.h + (h === "glass" ? 0.008 : 0.018), h === "glass" ? 0.008 : 0.012, N(4)), h === "glass" ? 0.009 : 0.02, 0.003), p.edge ?? M.hard, p.m.clone().multiply(placed([0, 0, h === "glass" ? -0.0052 : -0.0108])));
    else if (h === "cans") for (const [kind, x, y, r] of p.items) kind === "dial" && (K.add(turned([[r * 1.01, 0], [r * 1.02, 0.014], [r * 1.1, 0.017], [r * 1.14, 0.012], [r * 1.13, -0.05], [0, -0.05]], N(32)).rotateX(Math.PI / 2), p.edge ?? M.metal, p.m.clone().multiply(placed([x, y, -0.001]))));
    else if (h === "back") K.add(rbox(p.w + 0.03, p.h + 0.02, 0.06, 0.01, 2), M.hard, p.m.clone().multiply(placed([0, 0, -0.0315])));
    if (p.hood) hood(K, p.m, p.hood, p.w, p.h, p.hoodMat ?? M.pad, C, low);
    if (p.stalk) K.add(bar([[0, -p.h / 2, -0.015], [0, -p.h / 2 - 0.05, -0.05], [0, -p.h / 2 - 0.09, -0.12]], 0.02, 0.008, { seg: 8, rad: 8 }), M.metal, p.m);
  }
  for (const f of C.fit ?? []) fittings(K, C, seen(F, [f.at[0], f.at[1], F.lip + f.at[2]], f.tilt ?? 0.3, f.turn ?? 0), f.items, low);

  // --- the wheel's column, its stalks ---------------------------------------------------------------------------------------
  const wheelAt = seen(F, WHEEL.at, WHEEL.tilt), dish = C.wheel.dish ?? 0.03;
  K.add(turned([[0.026, -0.03], [0.034, 0.0], [0.044, 0.05], [0.056, 0.16], [0, 0.16]], N(18)).rotateX(-Math.PI / 2), M.hard, wheelAt.clone().multiply(placed([0, 0, -dish - 0.03])), 0.6);
  if (C.wheel.stalks !== false) for (const s of [-1, 1]) K.add(bar([[s * 0.035, 0, 0], [s * 0.09, 0.012, 0.004], [s * 0.135, 0.02, 0.008]], (k) => [0.007 - 0.001 * k, 0.0045], 0, { seg: 8, rad: 7 }), M.hard, wheelAt.clone().multiply(placed([0, -0.012, -dish - 0.05])));
  const wheel = buildWheel(F, C, low);

  // --- between the seats ----------------------------------------------------------------------------------------------------
  const T = { w: 0.2, y: 0.47, back: 0.42, end: -0.34, ...C.console }, zf = lip + 0.05;
  if (T.form !== "none") {
    const rows = [], n = N(16), top = [];
    for (let i = 0; i <= n; i++) {
      const k = i / n, z = lerp(zf, ez + T.end, k), y = lerp(cy - (T.up ?? 0.23), T.y, smoothT(clamp01(k * (T.fall ?? 2.4)))) - (T.y - T.back) * smoothT(clamp01(k * 2 - 1)), w = (T.w / 2) * (T.waist ? 1 - T.waist * Math.sin(k * Math.PI) : 1);
      const under = T.form === "bridge" ? y - 0.045 - 0.12 * smooth(0.55, 0.95, k) : 0.16;
      rows.push([[-w * 1.06, under, z], [-w, y - 0.022, z], [-w * 0.94, y - 0.005, z], [-w * 0.8, y, z], [0, y + 0.002, z], [w * 0.8, y, z], [w * 0.94, y - 0.005, z], [w, y - 0.022, z], [w * 1.06, under, z]]);
      top.push([[-w * 0.78, y + 0.0025, z], [0, y + 0.0045, z], [w * 0.78, y + 0.0025, z]]);
    }
    K.add(D.sharp ? flat(facing(skinOver(rows, { ring: T.form === "bridge", caps: true }))) : T.form === "bridge" ? facing(skinOver(rows, { ring: true, caps: true })) : facing(skinOver(rows), [0, 3, ez]), T.mat ?? M.lower);
    if (T.top) K.add(facing(skinOver(top.slice(0, Math.ceil(top.length * (T.topTo ?? 0.7)))), [0, 3, ez]), T.top);
    if (T.rail) for (const s of [0, 2]) K.add(bar(top.filter((_, i) => i % 2 === 0).map((r) => [r[s][0] * 1.12, r[s][1] + 0.003, r[s][2]]), 0.005, 0.005, { seg: N(20), rad: 6 }), T.rail);
    if (T.rest) K.add(rbox(T.w * 0.92, 0.05, 0.24, 0.02, 3), T.rest, placed([0, T.back + 0.022, ez - 0.2]));
    if (T.fit) { const k = 0.42, z = lerp(zf, ez + T.end, k), y = T.y + 0.005; fittings(K, C, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.PI / 2 + 0.06, Math.PI, 0, "YXZ")).setPosition(0, y, z), T.fit, low); }
  }
  const leverAt = C.lever ? [T.lever?.[0] ?? 0.02, T.y + 0.004, ez + (T.lever?.[1] ?? 0.32)] : null, lever = C.lever ? createKit(() => 0.7) : null;
  if (lever) {
    const kind = C.lever.kind, tall = C.lever.tall ?? 0.11;
    if (kind === "gate") { K.add(rbox(0.09, 0.012, 0.11, 0.003, 2), M.metal, placed([leverAt[0], leverAt[1] - 0.002, leverAt[2]])); for (const x of [-0.022, 0, 0.022]) K.add(rbox(0.007, 0.002, 0.07, 0.0009, 1), ["#050607", "plain", 0.9], placed([leverAt[0] + x, leverAt[1] + 0.0042, leverAt[2]])); K.add(rbox(0.05, 0.002, 0.007, 0.0009, 1), ["#050607", "plain", 0.9], placed([leverAt[0], leverAt[1] + 0.0043, leverAt[2]])); }
    else K.add(turned([[0.05, 0], [0.042, 0.012], [0.034, 0.014], [0.026, 0.034], [0.02, 0.036], [0.011, 0.058], [0, 0.058]], N(18)), C.lever.boot ?? M.seat, placed(leverAt), 0.8);
    lever.add(turned([[0, 0], [0.0062, 0], [0.0052, tall], [0, tall]], N(12)), M.metal);
    if (kind === "seq") lever.add(bar([[0, tall - 0.03, 0], [0, tall + 0.02, 0], [0, tall + 0.06, 0.004]], (k) => [0.013 + 0.003 * Math.sin(k * 3), 0.013], 0, { seg: 8, rad: N(12) }), C.lever.knob ?? M.rim);
    else lever.add(new THREE.SphereGeometry(C.lever.size ?? 0.023, N(20), N(14)), C.lever.knob ?? M.metal, placed([0, tall + 0.014, 0])), lever.add(turned([[0.0085, -0.008], [0.011, 0], [0.007, 0.008], [0, 0.008]], N(12)), M.metal, placed([0, tall - 0.008, 0]));
  }
  if (C.handbrake) { const [x, z, tall = 0.24] = C.handbrake; K.add(rbox(0.045, 0.03, 0.12, 0.006, 2), M.metal, placed([x, T.y + 0.012, ez + z])), K.add(bar([[x, T.y + 0.02, ez + z + 0.03], [x, T.y + 0.1, ez + z + 0.02], [x, T.y + tall, ez + z - 0.02]], 0.0085, 0.0085, { seg: 10, rad: N(10) }), M.metal), K.add(bar([[x, T.y + tall - 0.1, ez + z - 0.0], [x, T.y + tall + 0.02, ez + z - 0.024]], 0.0155, 0.0155, { seg: 4, rad: N(14) }), C.handbrakeGrip ?? ["#101114", "ribs"]); }

  // --- the doors: a pad under the window, the insert, an armrest, the pocket below ------------------------------------------------
  const za = Math.min(ez - 0.42, F.fe ? ez - 0.42 : rbz - 0.06), zb = lip + 0.1, X = { arm: 0.5, armW: 0.075, ...C.door };
  for (const sx of [1, -1]) {
    const n = N(20), top = [], mid = [], low3 = [], line = [];
    for (let i = 0; i <= n; i++) {
      const k = i / n, z = lerp(za, zb, k), W = hw(z), s = sill(z), arm = X.armW * smooth(0.98, 0.72, k) * smooth(-0.05, 0.12, k), y = X.arm + (X.rise ?? 0.06) * k;
      const p = (x, h) => [sx * (W - x), h, z];
      top.push([p(-0.02, s - 0.004), p(0.004, s + 0.003), p(0.026, s - 0.004), p(0.036, s - 0.024), p(0.034, s - 0.06)]);
      mid.push([p(0.033, s - 0.058), p(0.026, lerp(s, y, 0.45)), p(0.024, y + 0.03), p(0.032 + arm * 0.55, y + 0.012)]);
      low3.push([p(0.03 + arm * 0.55, y + 0.014), p(0.034 + arm, y + 0.004), p(0.036 + arm, y - 0.014), p(0.032 + arm * 0.4, y - 0.05), p(0.02, y - 0.1), p(0.03, 0.26), p(0.05, 0.16)]);
      line.push([sx * (W - 0.036), s - 0.056, z]);
    }
    const to = [0, ey, lerp(za, zb, 0.5)], put2 = (r, m2) => { const g = facing(skinOver(r), to); K.add(D.sharp && !X.soft ? flat(g) : g, m2); };
    put2(top, M.pad), put2(mid, M.door), put2(low3, M.doorLow ?? M.lower);
    if (C.stitch && !low) K.stitch(line, C.stitch, [-sx, 0.3, 0]);
    if (X.line) K.add(bar(line.map(([x, y, z]) => [x - sx * 0.002, y - 0.004, z]), 0.0016, 0.0016, { seg: N(20), rad: 5 }), [X.line === true ? S.accent : X.line, "glow"]);
    const zh = ez + (X.at ?? 0.2), wx = (z, x) => sx * (hw(z) - x), yh = X.arm + 0.07;
    if (X.pull === "strap") K.add(bar([[wx(zh - 0.09, 0.026), yh + 0.04, zh - 0.09], [wx(zh, 0.05), yh + 0.034, zh], [wx(zh + 0.09, 0.026), yh + 0.04, zh + 0.09]], 0.0022, 0.013, { seg: N(12), rad: 8, up: [1, 0, 0] }), X.pullMat ?? [S.accent, "cloth"]);
    else K.add(bar([[wx(zh - 0.1, 0.024), yh - 0.02, zh - 0.1], [wx(zh - 0.08, 0.055), yh + 0.0, zh - 0.07], [wx(zh + 0.05, 0.055), yh + 0.05, zh + 0.05], [wx(zh + 0.09, 0.024), yh + 0.07, zh + 0.08]], 0.009, 0.011, { seg: N(16), rad: 9 }), X.pullMat ?? M.metal);
    const face = (z, y, x = 0.026) => new THREE.Matrix4().makeRotationY(-sx * (Math.PI / 2)).setPosition(wx(z, x), y, z);
    if (X.speaker !== false && !low) fittings(K, C, face(ez + 0.44, 0.36, 0.024), [["grille", 0, 0, 0.062, X.speaker ?? M.metal]], low);
    fittings(K, C, face(ez + 0.34, sill(ez + 0.34) - 0.1, 0.028), [["btn", 0, 0, 0.05, 0.012, M.metal]], low); // (the latch)
    if (X.net) for (let i = 0; i < 5; i++) K.add(bar([[wx(ez + 0.05 + i * 0.07, 0.03), sill(ez) - 0.02, ez + 0.02 + i * 0.07], [wx(ez + 0.05 + i * 0.07, 0.03), 0.3, ez + 0.02 + i * 0.07]], 0.007, 0.0014, { seg: 3, rad: 5, up: [1, 0, 0] }), X.net);
  }

  // --- the roof: the lining, its front rail, the pillars, visors and the mirror; or none of it ----------------------------------------
  const roof = S.look.roof === "closed" ? C.roof ?? "closed" : S.look.roof, uT = 1 - B.screenU, U0 = B.rearU, lined = roof === "closed";
  if (!B.open) {
    const row = (u, k = 1, dn = 0.022) => { const r = ring(u); return Array.from({ length: low ? 7 : 17 }, (_, i) => (i / (low ? 3 : 8)) - 1).map((a) => [a * (r.wt - 0.006) * k, lerp(r.y1, r.y1 - 0.026, Math.abs(a) ** 4) - dn, r.z]); };
    const from = [ex, 0.3, ez], us = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
    if (lined) K.add(facing(skinOver(us(U0 - 0.03, uT + 0.015, N(8)).map((u) => row(u))), from), M.head);
    else {
      // a glass or a lifted-out roof: a rail before it, one behind, the long rails at its sides
      K.add(facing(skinOver(us(uT - 0.045, uT + 0.015, 3).map((u) => row(u))), from), M.head), K.add(facing(skinOver(us(U0 - 0.03, U0 + 0.05, 3).map((u) => row(u))), from), M.head);
      for (const s of [-1, 1]) K.add(bar(us(U0 - 0.02, uT, 6).map((u) => { const r = ring(u); return [s * (r.wt - 0.02), r.y1 - 0.04, r.z]; }), 0.026, 0.014, { seg: N(12), rad: N(9), up: [0, 1, 0] }), M.head);
      if (roof === "glass") K.add(bar(us(U0, uT, 4).map((u) => { const r = ring(u); return [0, r.y1 - 0.012, r.z]; }), 0.016, 0.006, { seg: 6, rad: 7, up: [0, 1, 0] }), M.hard);
    }
    // (its front rail, over the windshield's top from pillar to pillar)
    { const f = ring(uT + 0.004); K.add(bar(Array.from({ length: low ? 5 : 13 }, (_, i, l) => (i / (low ? 2 : 6)) - 1).map((a) => [a * (f.wt - 0.004), lerp(f.y1, f.y1 - 0.026, Math.abs(a) ** 4) - 0.017 - 0.01 * Math.abs(a) ** 12, f.z + 0.008]), (k) => { const e = smoothT(clamp01(Math.min(k, 1 - k) / 0.14)); return [0.002 + 0.011 * e, 0.0015 + 0.0075 * e]; }, 0, { seg: N(28), rad: N(9), up: [0, 1, 0] }), M.head); }
    // the pillars: from the dash's corners up to the roof, and back down behind you; the window's top and front frames
    for (const s of [-1, 1]) {
      const side = (u, k) => { const r = ring(u); return [s * (lerp(r.wb, r.wt, k) - 0.012), lerp(r.base, r.y1 - 0.02, k), r.z]; };
      K.add(bar(us(uT - 0.02, 0.995, 7).map((u) => { const r = ring(u); return [s * (r.wt - 0.002), r.y1 - 0.03, r.z]; }), (k) => [lerp(0.026, 0.034, k), lerp(0.017, 0.022, k)], 0, { seg: N(16), rad: N(10), up: [0, 1, 0] }), M.pillar ?? M.head);
      K.add(facing(skinOver(us(0.02, U0 + 0.02, N(6)).map((u) => [0, 0.35, 0.7, 1].map((k) => side(u, k)))), [0, ey, ez]), M.hard);
      K.add(bar(us(U0, uT, 5).map((u) => side(u, 0.97)), 0.012, 0.016, { seg: N(8), rad: 7 }), M.pillar ?? M.head);
      K.add(bar([side(U0 + 0.012, 0), side(U0 + 0.012, 0.5), side(U0 + 0.012, 1)], 0.03, 0.014, { seg: 6, rad: 8, up: [1, 0, 0] }), M.hard);
      const uq = lerp(uT, 1, 0.62); K.add(bar([side(uq, 0), side(uq, 1)], 0.006, 0.009, { seg: 2, rad: 6, up: [1, 0, 0] }), M.hard);
      if (C.visors !== false && lined && !low) { const r = ring(uT - 0.02); K.add(rbox(0.3, 0.012, 0.11, 0.005, 2), M.head, placed([s * 0.27, r.y1 - 0.036, r.z - 0.05], [-0.06, 0, 0])); }
    }
  } else {
    // a roadster: the windshield's own frame, and its header
    const w = B.wid(B.c1) * 0.72, f = (s, k) => [s * w * lerp(1, 0.92, k), cy + 0.28 * k, cz - 0.02 - 0.28 * k];
    K.add(bar([f(-1, 0), f(-1, 0.5), f(-1, 0.93), f(-0.9, 1), f(0, 1.05), f(0.9, 1), f(1, 0.93), f(1, 0.5), f(1, 0)], 0.011, 0.015, { seg: N(44), rad: N(10) }), M.metal);
  }
  const mir = B.open ? [0, cy + 0.215, cz - 0.27] : [0, ring(uT).y1 - 0.062, ring(uT).z + 0.03], mirror = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.05, Math.PI - 0.36, 0, "YXZ")).setPosition(...mir);
  if (C.mirror !== false) K.add(slab(outline(0.215, 0.056, 0.02, N(5)), 0.02, 0.006), M.hard, mirror.clone().multiply(placed([0, 0, -0.0115]))), K.add(bar([[mir[0], mir[1] + 0.02, mir[2] + 0.012], [mir[0], mir[1] + 0.055, mir[2] + 0.03]], 0.008, 0.008, { seg: 2, rad: 6 }), M.hard);

  // --- the floor, the pedals, what's behind the seats ---------------------------------------------------------------------------------
  const zr = F.fe ? rbz - 0.5 : rbz - 0.12, W0 = hw(ez);
  K.add(facing(skinOver([zr, ez - 0.2, ez + 0.4, cz + 0.12].map((z) => [-W0, 0, W0].map((x) => [x, 0.17, z]))), eye), M.floor);
  for (const s of [-1, 1]) K.add(rbox(0.42, 0.012, 0.55, 0.02, 2), C.mat ?? M.floor, placed([s * ex, 0.18, ez + 0.45]));
  for (const [x, w, h] of C.lever && S.curve !== "ev" ? [[0.13, 0.05, 0.06], [0.03, 0.06, 0.06], [-0.09, 0.05, 0.13]] : [[0.02, 0.085, 0.06], [-0.09, 0.05, 0.13]]) K.add(rbox(w, h, 0.012, 0.004, 2), M.metal, placed([ex + x, 0.31, Math.min(cz - 0.02, ez + 0.92)], [0.5, 0, 0])), K.add(bar([[ex + x, 0.32, Math.min(cz, ez + 0.94)], [ex + x, 0.42, Math.min(cz + 0.06, ez + 1)]], 0.007, 0.007, { seg: 2, rad: 5 }), M.metal);
  const wall = Math.min(ey - 0.12, B.top(Math.max(0, B.tOf(zr))) + 0.03);
  K.add(facing(skinOver([-1, -0.5, 0, 0.5, 1].map((a) => [[a * W0, 0.17, zr + 0.08], [a * W0, wall * 0.75, zr + 0.02], [a * W0, wall - 0.01, zr], [a * W0, wall, zr - 0.03], [a * W0, wall - 0.02, zr - 0.3]])), eye), C.wall ?? M.lower);
  if (F.fe && C.rear) for (const s of [-1, 1]) K.add(rbox(0.46, 0.46, 0.12, 0.05, 3), M.seat, placed([s * 0.32, 0.62, zr + 0.14], [-0.3, 0, 0])), K.add(rbox(0.46, 0.13, 0.36, 0.05, 3), M.seat2 ?? M.seat, placed([s * 0.32, 0.4, zr + 0.34], [0.12, 0, 0]));

  // --- the seats ------------------------------------------------------------------------------------------------------------------------
  for (const s of [1, -1]) seat(K, C, F, s * ex, low);
  if (C.cage) cage(K, C, F, ring, U0, uT, low, zr);
  C.extra?.({ K, F, V, N, low, S, C, fit: (m, items) => fittings(K, C, m, items, low), seen: (...a) => seen(F, ...a), bar, rbox, slab, turned, placed, knob, ringOf, outline, hw, sill, ring, lip, topY });

  // the wipers, resting on the windshield's foot outside
  if (!B.open) for (const [x0, x1] of [[0.34, -0.12], [-0.12, -0.44]]) { const on = (x, u) => { const r = ring(u); return [x, r.y1 + 0.012, r.z + 0.004]; }; K.add(bar([on(x0, 0.99), on(lerp(x0, x1, 0.5), 0.965), on(x1, 0.95)], 0.004, 0.003, { seg: 6, rad: 5 }), ["#0a0b0d", "plain", 0.6]); }

  return { F, K, wheel, lever, panels, wheelAt, leverAt, leverTall: (C.lever?.tall ?? 0.11) + 0.02, mirror, roof, ...glassOf(F, C, roof, mirror, low, K, M) };
}

/** A seat at x: a bucket's thin shell with pads and harness holes, or a tourer's deep chair. */
function seat(K, C, F, x, low) {
  const { ey, ez } = F, M = C.mats, race = C.seat !== "gt", y0 = 0.3, y1 = ey + (race ? 0.06 : 0.0), z0 = ez - 0.17, lean = 0.3, n = low ? 6 : 14, m = low ? 6 : 14;
  const wide = race ? 0.25 : 0.265, wing = race ? 0.13 : 0.085;
  const back = (k, a, out = 0) => { const y = lerp(y0, y1, k), sh = race ? 1 - 0.34 * smooth(0.72, 0.95, k) : 1 - 0.55 * smooth(0.8, 0.86, k), w = wide * sh * (1 - 0.1 * (1 - k)); return [x + a * w, y, z0 + 0.13 - lean * (k ** 1.2) * 0.62 + Math.abs(a) ** 3.4 * wing * (1 - 0.35 * k) - out]; };
  const base = (k, a, out = 0) => [x + a * wide, 0.285 + 0.05 * k + Math.abs(a) ** 3.4 * wing * 0.85 - out, lerp(z0 + 0.12, z0 + 0.58, k) + 0.02 * a * a];
  const grid = (f, a0, a1, k0, k1, mat, lift, to) => { const rows = []; for (let i = 0; i <= n; i++) { const r = []; for (let j = 0; j <= m; j++) r.push(f(lerp(k0, k1, i / n), lerp(a0, a1, j / m), lift)); rows.push(r); } K.add(facing(skinOver(rows), to), mat); };
  const front = [x, ey, ez + 1], up = [x, 3, ez + 0.2];
  grid(back, -1, 1, 0, 1, C.shell ?? (race ? ["#14161a", "carbon"] : M.seat), 0.03, [x, 0.6, ez - 3]), grid(back, -1, -0.56, 0, race ? 0.8 : 1, M.seat, 0, front), grid(back, 0.56, 1, 0, race ? 0.8 : 1, M.seat, 0, front), grid(back, -0.56, 0.56, 0, race ? 0.78 : 1, M.seat2 ?? M.seat, 0.004, front), grid(back, -0.8, 0.8, 0.8, 0.99, M.seat, 0.002, front);
  grid(base, -1, -0.56, 0, 1, M.seat, 0, up), grid(base, 0.56, 1, 0, 1, M.seat, 0, up), grid(base, -0.56, 0.56, 0, 1, M.seat2 ?? M.seat, 0.004, up);
  K.add(rbox(wide * 1.7, 0.1, 0.05, 0.02, 2), M.seat, placed([x, 0.28, z0 + 0.585]));
  if (!race) K.add(rbox(0.24, 0.15, 0.085, 0.04, low ? 2 : 4), M.seat, placed([x, ey - 0.03, ez - 0.155], [-0.18, 0, 0]));
  if (C.harness && (!low || x > 0)) {
    for (const s of [-1, 1]) K.add(bar([[x + s * 0.09, y1 - 0.1, z0 - 0.06], [x + s * 0.085, y1 - 0.14, z0 + 0.03], [x + s * 0.075, 0.6, z0 + 0.13], [x + s * 0.03, 0.42, z0 + 0.24]], 0.025, 0.0016, { seg: low ? 6 : 14, rad: 6, up: [0, 0.3, 1] }), [C.harness, "cloth"]), K.add(rbox(0.056, 0.034, 0.008, 0.004, 2), M.metal, placed([x + s * 0.077, 0.62, z0 + 0.138], [-0.35, 0, 0]));
    K.add(knob(0.028, 0.016, low ? 8 : 16).rotateX(-0.9), M.metal, placed([x, 0.42, z0 + 0.25]));
  }
}
/** A roll cage: a hoop behind the seats, bars down the pillars, a cross over your head; full: across the doors too. */
function cage(K, C, F, ring, u0, uT, low, zr) {
  const { hw, ez, cy, lip } = F, mat = C.cage.mat ?? ["#1b1e22", "plain", 0.42, 0.25], t = 0.0195, o = { seg: low ? 8 : 20, rad: low ? 6 : 10 }, z = Math.max(zr + 0.05, ez - 0.34), r = ring(F.uOf(z)), top = Math.min(r.y1, ring(u0 + 0.06).y1) - 0.05, w = Math.min(hw(z) - 0.05, r.wb - 0.06), wt = ring(u0 + 0.06).wt - 0.045;
  K.add(bar([[-w, 0.18, z], [-w, 0.55, z], [-lerp(w, wt, 0.8), top - 0.1, z], [-wt + 0.06, top, z], [0, top + 0.004, z], [wt - 0.06, top, z], [lerp(w, wt, 0.8), top - 0.1, z], [w, 0.55, z], [w, 0.18, z]], t, t, { ...o, seg: o.seg * 2 }), mat);
  K.add(bar([[-w, 0.5, z], [0, 0.5 + (top - 0.5) * 0.5, z], [w - 0.04, top - 0.08, z]], t * 0.8, t * 0.8, o), mat);
  const f = ring(uT), roofW = f.wt - 0.05, g = ring(0.97);
  if (C.cage.full) {
    for (const s of [-1, 1]) {
      K.add(bar([[s * (wt - 0.02), top - 0.01, z], [s * roofW, f.y1 - 0.052, f.z - 0.02], [s * lerp(roofW, g.wt - 0.03, 0.5), lerp(f.y1, g.y1, 0.42) - 0.045, lerp(f.z, g.z, 0.5)], [s * (g.wt - 0.025), cy - 0.0, g.z - 0.05], [s * (g.wt + 0.02), cy - 0.2, g.z - 0.03]], t * 0.9, t * 0.9, { ...o, seg: o.seg * 1.5 | 0 }), mat);
      for (const [a, b] of [[0.56, 0.3], [0.3, 0.54]]) K.add(bar([[s * (hw(z) - 0.06), a, z], [s * (hw(ez) - 0.055), (a + b) / 2, lerp(z, F.ez + lip, 0.5)], [s * (hw(ez + lip) - 0.06), b, F.ez + lip]], t * 0.85, t * 0.85, o), mat);
    }
    K.add(bar([[-roofW, f.y1 - 0.05, f.z - 0.02], [0, f.y1 - 0.042, f.z - 0.012], [roofW, f.y1 - 0.05, f.z - 0.02]], t * 0.9, t * 0.9, o), mat);
    K.add(bar([[-roofW, f.y1 - 0.055, f.z - 0.03], [wt - 0.04, top - 0.005, z]], t * 0.75, t * 0.75, o), mat);
  }
}

/** The glass as corners: { glass, pane }: [positions, normals, aGlass, index] of what stays, and of the driver's own window. */
function glassOf(F, C, roof, mirror, low, K, M) {
  const { B, ring, cz, cy } = F, uT = 1 - B.screenU, lists = { glass: { pos: [], edge: [], idx: [] }, pane: { pos: [], edge: [], idx: [] } };
  const sheet = (to, rows, edge) => { const L = lists[to], n = rows[0].length, o = L.pos.length / 3; rows.forEach((r, i) => r.forEach((p, j) => (L.pos.push(...p), L.edge.push(...edge(i / (rows.length - 1), j / (n - 1)))))); for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = o + i * n + j, c = a + n; L.idx.push(a, a + 1, c, a + 1, c + 1, c); } };
  const rows = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n)), n = low ? 8 : 14, away = (a, L) => Math.min(a, 1 - a) * L;
  if (B.open) {
    const w = B.wid(B.c1) * 0.72;
    sheet("glass", rows(6, (k) => rows(n, (a) => { const s = a * 2 - 1; return [s * w * lerp(0.985, 0.91, k), cy + 0.28 * k + 0.014 * (1 - s * s) * k, cz - 0.02 - 0.28 * k + 0.03 * (1 - s * s)]; })), (i, j) => [Math.min(away(j, 1.3), i * 0.4) + 0.02, 0]);
    // (its doors' quarter panes)
    for (const s of [-1, 1]) sheet(s > 0 ? "pane" : "glass", rows(4, (k) => rows(3, (h) => [s * (F.hw(cz) + 0.03 - 0.03 * h), F.sill(cz - 0.1) + h * 0.2 * (1 - k * 0.6), cz - 0.1 - k * 0.42 - h * 0.12])), (i, j) => [Math.min(away(i, 0.4), 0.03 + (1 - j) * 0.2), 0]);
  } else {
    const across = (u, a) => { const r = ring(u), s = a * 2 - 1, q = Math.abs(s); return [s * r.wt, (q > 0.5 ? lerp(r.y1, r.y1 - 0.025, (q - 0.5) * 2) : lerp(r.y1 + 0.004, r.y1, q * 2)), r.z]; };
    sheet("glass", rows(n, (k) => rows(n, (a) => across(lerp(uT, 1, k), a))), (i, j) => [Math.min(away(j, 1.05), away(i, 0.75)), 0]);
    if (roof === "glass") sheet("glass", rows(6, (k) => rows(n, (a) => across(lerp(B.rearU, uT, k), a))), () => [0.3, 0]);
    sheet("glass", rows(6, (k) => rows(8, (a) => across(lerp(0.02, B.rearU, k), a))), (i, j) => [Math.min(away(j, 1.05), away(i, 0.6)), 0]);
    const uq = lerp(uT, 1, 0.62), side = (s, u, k) => { const r = ring(u); return [s * lerp(r.wb, r.wt, k), lerp(r.base, r.y1 - 0.025, k), r.z]; };
    for (const s of [-1, 1]) {
      sheet(s > 0 ? "pane" : "glass", rows(8, (k) => rows(4, (h) => side(s, lerp(B.rearU + 0.01, uq, k), h))), (i, j) => [Math.min(away(i, 0.9), 0.02 + (1 - j) * 0.3), 0]);
      sheet("glass", rows(4, (k) => rows(4, (h) => side(s, lerp(uq, 1, k), h))), (i, j) => [Math.min(away(i, 0.3), 0.02 + (1 - j) * 0.2), 0]);
    }
  }
  // the mirrors: the one inside, the two on the doors
  const oval = (m, w, h) => { const o = outline(w, h, h * 0.45, low ? 2 : 5), P = new THREE.Vector3(), L = lists.glass, at = L.pos.length / 3; L.pos.push(...P.set(0, 0, 0).applyMatrix4(m)), L.edge.push(0, 2); for (const [x, y] of o) L.pos.push(...P.set(x, y, 0).applyMatrix4(m)), L.edge.push(x, 2 + y / h); o.forEach((_, i) => L.idx.push(at, at + 1 + i, at + 1 + ((i + 1) % o.length))); };
  if (C.mirror !== false) oval(mirror, 0.2, 0.044);
  const tm = B.c1 - 0.025, hp = B.half2(tm), f = 0.68 * (hp.length - 1), i = Math.floor(f), xm = lerp(hp[i][0], hp[i + 1][0], f - i), ym = lerp(hp[i][1], hp[i + 1][1], f - i), zm = B.zOf(tm), doors = [];
  for (const s of [-1, 1]) { const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.04, Math.PI + s * 0.3, 0, "YXZ")).setPosition(s * (xm + 0.2), ym + 0.1, zm - 0.125); oval(m, 0.206, 0.092), doors.push(m), K.add(slab(outline(0.224, 0.108, 0.048, low ? 2 : 6), 0.062, 0.008), M.hard, m.clone().multiply(placed([0, 0, -0.0325]))); }
  const done = {};
  for (const [k, L] of Object.entries(lists)) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(L.pos, 3)), g.setAttribute("aGlass", new THREE.Float32BufferAttribute(L.edge, 2)), g.setIndex(L.idx), g.computeVertexNormals(), (done[k] = g); }
  const r = B.open ? null : ring(F.uOf(F.ez + 0.1)), drop = r ? [r.wb - r.wt, r.base - r.y1 + 0.03] : [0.02, -0.2];
  return { ...done, drop, doorMirrors: doors };
}
