// The Sendlands' small lively things, each a build for wild-kits.js: what every skill gathers (its "bloom", drawn white
// and tinted by its tier), the farm's crops, a player's signpost, the caravans' ponies, birds, hares, frogs and crabs,
// the farm's fence and the crystal-grown lips of the rifts.
//   Object.assign(K.BUILDS, lifeBuilds(tools, low))            fence(M, runs, at) · riftLip(T, rift, at)
import * as THREE from "three";
import { mesher } from "../colosseum/mason.js";
import { DARK, GOLD, IRON, LIGHT, OAK, TAU, leaves, rnd } from "./builders.js";

/** A body part: a smooth skin round points [x, y, z, how tall, how wide], its ends rounded off. */
export function limb(M, pts, color, { seg = 10, rows = 10, cap = 3, mat = null } = {}) {
  const P = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), curve = new THREE.CatmullRomCurve3(P), span = P[P.length - 1].clone().sub(P[0]), ref = Math.abs(span.x) < 0.7 * span.length() ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const size = (t, k) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i, s = u * u * (3 - 2 * u), a = pts[i], b = pts[i + 1]; return (a[k] ?? a[3]) * (1 - s) + (b[k] ?? b[3]) * s; };
  const rings = []; // [t, how far past the end, how much of its width]
  for (let i = cap; i > 0; i--) { const a = (i / cap) * 1.45; rings.push([0, -Math.sin(a), Math.cos(a)]); }
  for (let i = 0; i <= rows; i++) rings.push([i / rows, 0, 1]);
  for (let i = 1; i <= cap; i++) { const a = (i / cap) * 1.45; rings.push([1, Math.sin(a), Math.cos(a)]); }
  const pos = [], idx = [];
  for (const [t, past, k] of rings) {
    const c = curve.getPoint(t), T = curve.getTangent(t), a = T.clone().cross(ref).normalize(), b = a.clone().cross(T).normalize(), h = size(t, 3), w = size(t, 4);
    c.addScaledVector(T, past * Math.min(h, w));
    for (let j = 0; j < seg; j++) { const g = (j / seg) * TAU, v = c.clone().addScaledVector(a, Math.cos(g) * h * k).addScaledVector(b, Math.sin(g) * w * k); pos.push(v.x, v.y, v.z); }
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = a + seg, d = b + seg; idx.push(a, b, d, a, d, c); }
  const n = pos.length / 3, end = (rings.length - 1) * seg;
  for (let j = 1; j + 1 < seg; j++) idx.push(0, j + 1, j, end, end + j, end + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setIndex(idx), g.computeVertexNormals();
  const p0 = new THREE.Vector3(pos[0], pos[1], pos[2]).sub(curve.getPoint(0)), N = g.attributes.normal; // (outward, whichever way the frame turned)
  if (p0.dot(new THREE.Vector3(N.getX(0), N.getY(0), N.getZ(0))) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2], idx[i + 2] = t; } g.setIndex(idx), g.computeVertexNormals(); }
  M.take(g, color, mat), g.dispose();
  return n;
}

export function lifeBuilds(tools, low) {
  const { pose, crystal, hoop, spray, post, tube, finial, plank, crag } = tools, B = {}, S = low ? { seg: 6, rows: 5, cap: 2 } : { seg: 12, rows: 10 }, C = low ? { seg: 6, rows: 4, cap: 1 } : { seg: 8, rows: 5, cap: 2 }, D = { seg: 5, rows: 3, cap: 1 };
  const ball = (M, x, y, z, r, color, sy = 1, sz = 1) => { const n = r < 0.03 ? 6 : low ? 8 : 12, g = new THREE.SphereGeometry(r, n, Math.round(n * 0.7)).scale(1, sy, sz); M.take(g, color, pose(x, y, z)), g.dispose(); };
  const eye = (M, x, y, z, r) => { ball(M, x, y, z, r, "#14100f"), ball(M, x + Math.sign(x) * r * 0.42, y + r * 0.42, z + r * 0.62, r * 0.3, "#ffffff"); };
  const torus = (M, r, t, color, m, n = low ? 24 : 40) => { const g = new THREE.TorusGeometry(r, t, t < 0.02 ? 4 : low ? 5 : 8, n); M.take(g, color, m), g.dispose(); };

  // --- what you gather, white: art.js tints it by its tier ---
  B["bloom:hashing"] = [({ base }) => {
    const G = base("gem"); for (const [x, z, r, h, rx, rz, yaw] of [[0, 0, 0.17, 1.35, 0.04, -0.03, 0.3], [0.3, 0.1, 0.12, 0.92, 0.12, -0.34, 1.1], [-0.27, -0.06, 0.13, 1.0, -0.08, 0.36, 0.7], [0.08, 0.3, 0.1, 0.66, 0.46, -0.08, 0.2], [-0.1, -0.29, 0.1, 0.72, -0.42, 0.1, 1.6], [0.36, -0.24, 0.07, 0.5, -0.36, -0.5, 0.9], [-0.36, 0.22, 0.075, 0.54, 0.38, 0.52, 0.4]]) crystal(G, x, 0.24, z, r, h, "#ffffff", yaw, rx, rz);
    if (!low) for (const [x, z, a] of [[0.52, 0.4, 0.4], [-0.6, 0.1, 2], [0.1, -0.56, 4]]) crystal(G, x, 0.1, z, 0.045, 0.26, "#ffffff", a, 0.4, -0.3);
  }];
  B["bloom:farming"] = [({ base }) => {
    const F = base("petal"), flower = (x, y, z, s, tilt) => { for (const [n, r, up, c] of [[6, 0.2, 0.05, "#ffffff"], [5, 0.13, 0.12, "#e4e4e4"]]) for (let k = 0; k < n; k++) { const a = ((k + (r < 0.15 ? 0.5 : 0)) / n) * TAU, q = mesher(); limb(q, [[0, 0, 0.03, 0.012, 0.03], [0, up * 0.5, r * 0.55, 0.014, 0.075], [0, up * 1.7, r, 0.008, 0.03]], c, { seg: 4, rows: 3, cap: 1 }); const g = q.geo(); F.take(g, null, pose(x, y, z, 0, s, tilt).multiply(pose(0, 0, 0, a))), g.dispose(); } ball(base("glow"), x, y + 0.045 * s, z, 0.055 * s, "#ffffff", 0.7); };
    flower(0, 0.66, 0, 1.5, 0.12), flower(0.3, 0.5, 0.16, 0.9, 0.4), flower(-0.26, 0.48, -0.18, 0.95, -0.35);
  }];
  B["bloom:fishing"] = [({ base }) => {
    const F = base("petal"), p = [[0, 0.22], [0.012, 0.21], [0.014, 0.12, 1], [0.05, 0.09, 1], [0.075, 0.02, 1], [0.05, -0.05, 1], [0, -0.07]]; F.lathe(0.9, 0.06, 0.4, p, { seg: 16, color: "#ffffff" }), torus(F, 0.076, 0.008, "#2a2a2a", pose(0.9, 0.08, 0.4, 0, 1, Math.PI / 2), 24);
    for (const [r, t] of [[0.2, 0.014], [0.38, 0.011], [0.6, 0.007]]) torus(base("glow"), r, t, "#ffffff", pose(0.9, 0.035, 0.4, 0, 1, Math.PI / 2).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)));
  }];
  B["bloom:validating"] = [({ base }) => {
    const g = new THREE.OctahedronGeometry(0.3).scale(1, 1.15, 1); base("gem").take(g, "#ffffff", pose(0, 1.36, 0, 0.4)), g.dispose(); const c = new THREE.OctahedronGeometry(0.1); base("glow").take(c, "#ffffff", pose(0, 1.36, 0, 0.4)), c.dispose();
    for (const [rx, r] of [[Math.PI / 2 + 0.35, 0.46], [Math.PI / 2 - 0.35, 0.46]]) torus(base("glow"), r, 0.012, "#ffffff", pose(0, 1.36, 0, 0, 1, rx));
    for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.4, h = new THREE.OctahedronGeometry(0.045); base("gem").take(h, "#ffffff", pose(Math.sin(a) * 0.46, 1.36 + Math.cos(a) * 0.16, Math.cos(a) * 0.46)), h.dispose(); }
  }];
  B["bloom:bridging"] = [({ base }) => {
    for (let s = 0; s < 3; s++) { const pts = []; for (let k = 0; k <= 16; k++) { const u = k / 16, a = u * TAU * 1.5 + (s * TAU) / 3, e = 0.075 * Math.sin(u * Math.PI); pts.push([-0.46 + 0.92 * u, 0.92 - 0.12 * Math.sin(u * Math.PI) + Math.sin(a) * e, Math.cos(a) * e]); } tube(base("glow"), pts, 0.016, "#ffffff", low ? 16 : 40, 6); }
    for (const [x, y, r] of [[0, 0.8, 0.1], [-0.27, 0.85, 0.055], [0.27, 0.85, 0.055]]) { const g = new THREE.OctahedronGeometry(r).scale(0.8, 1.2, 0.8); base("gem").take(g, "#ffffff", pose(x, y, 0, 0.5)), g.dispose(); }
  }];
  B["bloom:warding"] = [({ base }) => {
    const G = base("glow"), at = (m) => pose(0, 1.62, 0, 0, 1, -0.12).multiply(m); torus(G, 0.38, 0.016, "#ffffff", at(pose(0, 0, 0))), torus(G, 0.29, 0.008, "#ffffff", at(pose(0, 0, 0)));
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, q = mesher(); q.block(0, -0.02, 0, k % 3 ? 0.012 : 0.022, k % 3 ? 0.04 : 0.065, 0.012, "#ffffff", { r: 0, bottom: true }); const g = q.geo(); G.take(g, null, at(pose(Math.sin(a) * 0.335, Math.cos(a) * 0.335, 0, 0, 1, 0, -a))), g.dispose(); }
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU, b = a + TAU / 3, p = (t) => [Math.sin(t) * 0.28, Math.cos(t) * 0.28]; const [x0, y0] = p(a), [x1, y1] = p(b), l = Math.hypot(x1 - x0, y1 - y0), g = new THREE.CylinderGeometry(0.006, 0.006, l, 5); G.take(g, "#ffffff", at(pose((x0 + x1) / 2, (y0 + y1) / 2, 0, 0, 1, 0, Math.atan2(-(x1 - x0), y1 - y0)))), g.dispose(); }
    const d = new THREE.OctahedronGeometry(0.11).scale(0.8, 1.35, 0.6); base("gem").take(d, "#ffffff", at(pose(0, 0, 0))), d.dispose();
  }];
  B["bloom:trading"] = [({ base }) => {
    const coin = [[0, 0.036], [0.085, 0.036], [0.092, 0.046], [0.116, 0.044], [0.116, 0]], r = rnd(9), M = base("gold");
    for (const [x, z, n, y] of [[-0.06, 0.06, 6, 0.61], [0.16, -0.1, 4, 0.61], [0.56, 0.34, 5, 0.42], [-0.2, -0.16, 2, 0.61]]) for (let k = 0; k < n; k++) M.lathe(x + (r() - 0.5) * 0.024, y + k * 0.047, z + (r() - 0.5) * 0.024, coin, { seg: low ? 8 : 14, color: "#ffffff" });
    const g = mesher(); g.lathe(0, 0, 0, coin, { seg: low ? 8 : 14, color: "#ffffff" }); const c = g.geo(); M.take(c, null, pose(0.08, 0.72, 0.2, 0.4, 1, 1.2)), c.dispose();
  }];
  B["bloom:spirit"] = [({ base }) => {
    const G = base("glow"), wisp = (x, y, z, s, a) => limb(G, [[x, y, z, 0.13 * s], [x + Math.sin(a) * 0.05 * s, y + 0.16 * s, z + Math.cos(a) * 0.05 * s, 0.1 * s], [x - Math.sin(a) * 0.04 * s, y + 0.34 * s, z - Math.cos(a) * 0.04 * s, 0.045 * s], [x + Math.sin(a) * 0.05 * s, y + 0.5 * s, z + Math.cos(a) * 0.05 * s, 0.006 * s]], "#ffffff", { seg: low ? 5 : 8, rows: low ? 4 : 7, cap: 2 });
    wisp(0, 0.92, 0, 1.25, 0.5); for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU + 0.3; wisp(Math.sin(a) * 0.42, 0.8 + k * 0.16, Math.cos(a) * 0.42, 0.42, a); }
    for (const [r, y, rx] of [[0.42, 1.02, 0.25], [0.3, 0.7, -0.15]]) torus(G, r, 0.007, "#ffffff", pose(0, y, 0, 0, 1, Math.PI / 2 + rx));
  }];

  // --- the farm's crop, ripening white to its tier; a player's signpost ---
  B.crop = [({ base }) => { const F = base("petal"); limb(F, [[0, -0.05, 0, 0.022], [0.02, 0.25, 0.01, 0.018], [0, 0.5, 0, 0.014]], "#7fae5c", { seg: 6, rows: 4 }); for (let k = 0; k < 5; k++) { const a = k * 2.4, y = 0.08 + k * 0.08, l = 0.3 - k * 0.03; limb(F, [[0, y, 0, 0.008, 0.02], [Math.sin(a) * l * 0.6, y + 0.12, Math.cos(a) * l * 0.6, 0.008, 0.055], [Math.sin(a) * l, y + 0.05, Math.cos(a) * l, 0.005, 0.01]], k % 2 ? "#6f9c4e" : "#86b460", { seg: 6, rows: 4 }); } F.lathe(0, 0.46, 0, [[0, 0.24], [0.05, 0.225, 1], [0.12, 0.15, 1], [0.12, 0.08, 1], [0.05, 0, 1], [0, -0.01]], { seg: 12, color: "#ffffff" }); }];
  B.sign = [({ base }) => {
    const W = base("wood"), G = base("gold"); for (const s of [-1, 1]) post(W, s * 0.78, -0.4, 0, 2.75, 0.07, DARK, 10), finial(base, s * 0.78, 2.36, 0, 0.36);
    for (let k = 0; k < 4; k++) W.block(0, 1.32 + k * 0.215, 0, 1.6, 0.205, 0.07, k % 2 ? OAK : "#96683c", { r: 0.014, bottom: true }); for (const y of [1.26, 2.18]) W.block(0, y, 0, 1.78, 0.08, 0.12, DARK, { r: 0.012, bottom: true });
    for (const s of [-1, 1]) for (const y of [1.36, 2.12]) for (const f of [-1, 1]) G.lathe(s * 0.68, y, f * 0.04, [[0, 0.03], [0.022, 0.018, 1], [0.026, 0]], { seg: 8, color: GOLD }); for (const f of [-1, 1]) G.block(0, 1.42, f * 0.042, 1.2, 0.02, 0.012, GOLD, { r: 0, bottom: true });
    for (let k = 0; k < (low ? 3 : 8); k++) spray(base("leaf"), Math.sin(k * 2.4) * 0.9, 0.12, Math.cos(k * 2.4) * 0.22, [Math.sin(k), 1, Math.cos(k * 2.4)], 0.42, leaves[k % 3], 1);
  }];

  // --- a pony in harness, facing +z; its legs swing from the hip (their own instances) ---
  const COAT = "#b98a5e", MANE = "#4a3426";
  B.pony = [({ base }) => {
    const T = base("toon"); limb(T, [[0, 1.02, -0.66, 0.24, 0.22], [0, 1.03, -0.34, 0.33, 0.3], [0, 0.99, 0.04, 0.31, 0.3], [0, 1.03, 0.42, 0.32, 0.28], [0, 1.08, 0.64, 0.22, 0.2]], COAT, { seg: low ? 8 : 16, rows: low ? 6 : 14 });
    limb(T, [[0, 1.06, 0.5, 0.25, 0.17], [0, 1.34, 0.74, 0.18, 0.12], [0, 1.62, 0.88, 0.13, 0.1]], COAT, S), limb(T, [[0, 1.67, 0.86, 0.13, 0.115], [0, 1.6, 1.06, 0.115, 0.1], [0, 1.47, 1.28, 0.085, 0.08]], COAT, S), limb(T, [[0, 1.485, 1.24, 0.086, 0.083], [0, 1.45, 1.33, 0.075, 0.075]], "#e6d0b2", { seg: S.seg, rows: 3 });
    for (const s of [-1, 1]) { limb(T, [[s * 0.07, 1.74, 0.84, 0.035, 0.045], [s * 0.1, 1.92, 0.86, 0.01, 0.012]], COAT, { seg: 6, rows: 4 }), eye(T, s * 0.103, 1.665, 1.0, 0.03), ball(T, s * 0.035, 1.49, 1.395, 0.012, "#4a3426"), limb(T, [[s * 0.2, 1.0, -0.5, 0.2, 0.1], [s * 0.22, 0.78, -0.48, 0.12, 0.07]], COAT, { seg: S.seg, rows: 4 }); }
    for (let k = 0; k < (low ? 4 : 10); k++) { const t = k / (low ? 3 : 9), y = 1.2 + 0.56 * t, z = 0.44 + 0.32 * t; limb(T, [[0, y + 0.03, z - 0.02, 0.06, 0.03], [0.07, y - 0.05, z - 0.06, 0.05, 0.022], [0.12, y - 0.2, z - 0.03, 0.01, 0.008]], k % 2 ? MANE : "#5a4030", { seg: 6, rows: 4 }); } limb(T, [[0, 1.8, 0.82, 0.05, 0.035], [0.02, 1.76, 0.97, 0.035, 0.03], [0.02, 1.66, 1.04, 0.008]], MANE, { seg: 6, rows: 4 });
    for (const [x, c] of [[0, MANE], [0.045, "#5a4030"], [-0.045, "#3c2a1f"]]) limb(T, [[x * 0.4, 1.14, -0.82, 0.045], [x, 0.98, -1.0, 0.07], [x * 1.4, 0.62, -1.04, 0.055], [x, 0.38, -0.98, 0.01]], c, { seg: 7, rows: 6 });
    torus(base("goods"), 0.27, 0.055, "#6a3a26", pose(0, 1.16, 0.6, 0, 1, -0.75).multiply(new THREE.Matrix4().makeScale(0.82, 1.1, 1)), 24); const g = new THREE.CylinderGeometry(0.345, 0.345, 0.4, low ? 10 : 20, 1, true, -1.25, 2.5).rotateX(-Math.PI / 2).scale(0.92, 1, 1); base("petal").take(g, "#2f6b4c", pose(0, 1.02, 0.08)), g.dispose();
    for (const s of [-1, 1]) { plank(base, [s * 0.31, 1.0, 0.55], [s * 0.36, 0.92, -1.1], 0.03, 0.05, "#5a3323"), ball(base("gold"), s * 0.29, 1.12, 0.62, 0.035, GOLD); } hoop(base("goods"), 0, 0, 0, 0.108, 0.012, "#5a3323", pose(0, 1.52, 1.18, 0, 1, 0.55));
  }];
  B.leg = [({ base }) => { const T = base("toon"); limb(T, [[0, 0.06, 0, 0.1, 0.085], [0, -0.24, 0.02, 0.07, 0.06], [0, -0.46, -0.01, 0.052, 0.05], [0, -0.74, 0, 0.048, 0.045]], COAT, { seg: low ? 6 : 10, rows: low ? 4 : 8 }), limb(T, [[0, -0.68, 0, 0.056, 0.054], [0, -0.8, 0.01, 0.062, 0.06]], "#efe2cc", { seg: 8, rows: 3 }), T.lathe(0, -0.93, 0.015, [[0.055, 0.1], [0.075, 0]], { seg: 10, color: "#2c211b" }); }];

  // --- wings and paws: one skin each, white, tinted to its country ---
  B.bird = [({ base }) => {
    const T = base("toon"); limb(T, [[0, 0, -0.3, 0.03, 0.03], [0, 0, -0.1, 0.09, 0.09], [0, 0.02, 0.14, 0.085, 0.085], [0, 0.06, 0.28, 0.06, 0.06]], "#ffffff", C), limb(T, [[0, 0.055, 0.33, 0.025, 0.022], [0, 0.04, 0.42, 0.006]], "#8a6a3a", D);
    for (const s of [-1, 0, 1]) limb(T, [[0, 0, -0.26, 0.01, 0.03], [s * 0.05, 0.01, -0.42, 0.008, 0.035], [s * 0.1, 0.0, -0.52, 0.004, 0.02]], "#d8d8d8", D);
    for (const s of [-1, 1]) { limb(T, [[s * 0.05, 0.05, 0.04, 0.11, 0.02], [s * 0.34, 0.2, 0.06, 0.12, 0.014], [s * 0.62, 0.22, -0.02, 0.085, 0.01], [s * 0.88, 0.16, -0.16, 0.02, 0.006]], "#ffffff", C); for (let k = 0; k < (low ? 0 : 6); k++) { const x = 0.16 + k * 0.12; limb(T, [[s * x, 0.11 + 0.09 * Math.sin(x * 3.2), -0.02 - k * 0.014, 0.03, 0.006], [s * (x + 0.05), 0.1 + 0.09 * Math.sin(x * 3.2), -0.2 - 0.03 * Math.sin(k), 0.014, 0.004]], "#c4c4c4", D); } eye(T, s * 0.045, 0.085, 0.3, 0.012); }
  }];
  B.hare = [({ base }) => {
    const T = base("toon"); limb(T, [[0, 0.16, -0.16, 0.12, 0.11], [0, 0.17, -0.02, 0.13, 0.12], [0, 0.16, 0.12, 0.09, 0.085]], "#ffffff", C), limb(T, [[0, 0.25, 0.12, 0.085, 0.08], [0, 0.24, 0.24, 0.055, 0.052]], "#ffffff", C), ball(T, 0, 0.2, -0.29, 0.055, "#fff8ee");
    for (const s of [-1, 1]) { limb(T, [[s * 0.03, 0.31, 0.12, 0.02, 0.026], [s * 0.05, 0.45, 0.08, 0.016, 0.03], [s * 0.055, 0.56, 0.05, 0.005, 0.01]], "#ffffff", D), limb(T, [[s * 0.035, 0.34, 0.133, 0.008, 0.014], [s * 0.052, 0.5, 0.086, 0.004, 0.012]], "#e8b8a8", D), limb(T, [[s * 0.09, 0.13, -0.14, 0.09, 0.05], [s * 0.1, 0.05, -0.05, 0.04, 0.035]], "#f0f0f0", D), limb(T, [[s * 0.1, 0.022, -0.12, 0.02, 0.028], [s * 0.1, 0.022, 0.04, 0.018, 0.026]], "#fff8ee", D), limb(T, [[s * 0.05, 0.12, 0.11, 0.035], [s * 0.05, 0.02, 0.14, 0.022]], "#ffffff", D), eye(T, s * 0.062, 0.275, 0.19, 0.016); } ball(T, 0, 0.255, 0.295, 0.012, "#c06a6a");
  }];
  B.frog = [({ base }) => {
    const T = base("toon"); limb(T, [[0, 0.1, -0.16, 0.06, 0.09], [0, 0.14, 0, 0.1, 0.14], [0, 0.17, 0.12, 0.07, 0.12]], "#ffffff", C), limb(T, [[0, 0.075, -0.06, 0.05, 0.1], [0, 0.1, 0.12, 0.06, 0.1]], "#fff6d8", C);
    for (const s of [-1, 1]) { ball(T, s * 0.075, 0.235, 0.12, 0.045, "#ffffff"), eye(T, s * 0.083, 0.245, 0.135, 0.032), limb(T, [[s * 0.12, 0.08, -0.12, 0.05, 0.04], [s * 0.22, 0.07, 0.02, 0.035], [s * 0.17, 0.025, -0.1, 0.02], [s * 0.21, 0.014, 0.05, 0.01, 0.04]], "#e8e8e8", { seg: 6, rows: 6, cap: 1 }), limb(T, [[s * 0.1, 0.09, 0.1, 0.03], [s * 0.15, 0.04, 0.15, 0.02], [s * 0.16, 0.012, 0.21, 0.008, 0.03]], "#e8e8e8", D); }
  }];
  B.crab = [({ base }) => {
    const T = base("toon"), g = new THREE.SphereGeometry(1, low ? 10 : 20, low ? 6 : 12).scale(0.2, 0.105, 0.155); T.take(g, "#ffffff", pose(0, 0.13, 0)), g.dispose(); for (let k = 0; k < 5; k++) ball(T, (k - 2) * 0.06, 0.225 - Math.abs(k - 2) * 0.014, -0.03 + 0.02 * (k % 2), 0.018, "#e0e0e0");
    for (const s of [-1, 1]) { for (let k = 0; k < 3; k++) limb(T, [[s * 0.15, 0.12, 0.05 - k * 0.07, 0.02], [s * 0.27, 0.16, 0.07 - k * 0.09, 0.016], [s * 0.33, 0.0, 0.08 - k * 0.11, 0.005]], "#e8e8e8", D); limb(T, [[s * 0.14, 0.12, 0.1, 0.024], [s * 0.22, 0.13, 0.2, 0.022]], "#e8e8e8", D); for (const [a, r] of [[0.0, 0.032], [0.05, 0.02]]) limb(T, [[s * (0.215 - a * 0.4), 0.13 + a, 0.2, r * 0.8], [s * (0.2 - a), 0.145 + a, 0.27, r], [s * (0.14 - a * 0.4), 0.14 + a * 0.4, 0.33, 0.006]], "#ffffff", D); limb(T, [[s * 0.05, 0.2, 0.11, 0.01], [s * 0.055, 0.27, 0.13, 0.009]], "#e8e8e8", D), eye(T, s * 0.056, 0.285, 0.135, 0.02); }
  }];

  /** A post-and-rail fence along runs [[ax, az, bx, bz]], a gap for a gate in the middle of each; at(x, z): the ground. */
  const fence = (base, runs, at) => {
    const W = base("wood"), r = rnd(31);
    for (const [ax, az, bx, bz] of runs) {
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.round(L / 2.2)), p = (k) => { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; return [x, at(x, z), z]; }, gate = Math.floor(n / 2);
      for (let k = 0; k <= n; k++) { const [x, y, z] = p(k), big = k === gate || k === gate + 1; post(W, x, y - 0.4, z, big ? 2.0 : 1.62 + r() * 0.06, big ? 0.12 : 0.085, DARK, 8), big && finial(base, x, y + 1.62, z, 0.4); if (k < n && k !== gate) { const [u, v, w] = p(k + 1); for (const h of [0.42, 0.78, 1.1]) plank(base, [x, y + h + (r() - 0.5) * 0.05, z], [u, v + h + (r() - 0.5) * 0.05, w], 0.055, 0.12, h > 1 ? OAK : "#96683c"); } }
    }
  };
  /** A rift's lip: broken rock leaning back from the drop, crystal grown between; f { cx, cy, rx, ry }. */
  const riftLip = (base, f, at) => {
    const r = rnd(Math.round(f.cx + f.cy)), n = Math.min(low ? 60 : 130, Math.max(24, Math.round(((f.rx + f.ry) * Math.PI) / 9))), big = 1.9;
    for (let k = 0; k < n; k++) {
      const a = ((k + r() * 0.6) / n) * TAU, out = 2 + r() * 7, s = Math.sin(a), c = Math.cos(a), x = f.cx + c * (f.rx + out), z = f.cy + s * (f.ry + out), y = at(x, z);
      if (k % 3) crag(base("plain"), x, y - 0.6, z, (0.6 + r() * 0.8) * big, (1.7 + r() * r() * 3.4) * big, k % 2 ? "#3d3548" : "#4a4056", k, s * 0.2, -c * 0.2);
      else for (let j = 0; j < 4; j++) { const e = j * 1.7 + r(); crystal(base("gem"), x + Math.sin(e) * 0.36 * j, y - 0.3, z + Math.cos(e) * 0.36 * j, (0.2 - j * 0.03) * big, (1.9 - j * 0.38 + r() * 0.5) * big, j % 2 ? "#8f6bd8" : "#6f8ae0", r() * 3, s * 0.2 + Math.cos(e) * 0.12 * j, -c * 0.2 - Math.sin(e) * 0.12 * j); }
    }
  };
  return { builds: B, fence, riftLip };
}
