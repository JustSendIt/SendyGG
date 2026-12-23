// The deep sea's 19 creatures (UNIVERSE.md §4 "The sea"; the list, their depths and homes: sea/species.js) and the
// pod of dolphins that helps a swimmer (sea/dolphins.js says when). Realistic shapes and markings in the world's toy
// style: glossy vertex-coloured bodies, the cyan rim light every toy has, Send-lime and neon touches (a turtle's scute
// seams, the anglerfish's lure, the squid's photophores, the jellies' glow). Each species is one InstancedMesh whose
// vertex shader swims it (a fish's tail, a whale's flukes, a ray's wings, a turtle's flippers, a jelly's bell, an
// octopus's arms, a crab's legs); its animals wander their homes in their own depth band with a little character
// (sharks circle past for a look, squid jet off, pufferfish puff up, clownfish duck into their anemones, dolphins
// leap, the humpback comes up to blow). Only what's near the camera is moved and drawn; phones get fewer. Dolphins keep
// clear of jet skis (sea/dolphins.js skiDodge): near a rider they swim off square to its line and dive under it, and
// they're never solid to one (they're not in bump.js's vehicles), so a dolphin can't knock a rider off.
//
//   const sea = createCreatures({ scene, eng, ocean, deep, layout, camera, player, bus, bumps });
//   sea.update(dt, t, { reduced, under, help, events, me, heading, swimming, depth, riders })   every frame
import * as THREE from "three";
import { hash01, rng } from "../layout.js";
import { PAL, neon, paint, withRim } from "../mats.js";
import { Chip } from "../sounds.js";
import { SPECIES, bandOver, countOn, homeFits } from "./species.js";
import { DOLPHIN, jetRiders, skiDodge } from "./dolphins.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp, smooth as sm, wrapAngle as wrapA, mix3 as mixC, plainGeo as bare } from "../../helpers.js";

const TAU = Math.PI * 2;
const C = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
// (no dolphin is solid to a vehicle: they swim clear of jet skis instead, so one can never throw a rider off)

// --- shapes (metres, +z forward, y up) -----------------------------------------------------------------------------------
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const solid = (g, hex, m) => {
  if (m) g.applyMatrix4(m);
  return paint(bare(g), hex);
};
/** The profile [[z, r]] resampled to n rings (smooth markings need the vertices). */
function dense(prof, n) {
  const out = [], z0 = prof[0][0], z1 = prof[prof.length - 1][0];
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    let k = 0;
    while (k < prof.length - 2 && prof[k + 1][0] < z) k++;
    const [za, ra] = prof[k], [zb, rb] = prof[k + 1], t = clamp((z - za) / (zb - za || 1), 0, 1);
    out.push([z, ra + (rb - ra) * t]);
  }
  return out;
}
/** A body of revolution along z (the profile [[z, r]] from tail to nose), sx wide and sy tall, painted col(x, y, z, angle). */
function lathe(prof, { seg = 16, sx = 1, sy = 1, dy = null, col }) {
  const pos = [], cols = [], idx = [];
  for (let i = 0; i < prof.length; i++) {
    const [z, r] = prof[i], oy = dy ? dy(z) : 0;
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * TAU, x = Math.sin(a) * r * sx, y = Math.cos(a) * r * sy + oy;
      pos.push(x, y, z);
      cols.push(...col(x, y, z, a));
    }
  }
  for (let i = 0; i < prof.length - 1; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j, b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return bare(g);
}
/** A flat fin from an outline [[u, v]]: "v" stands up (u along z, v up, thin across x), "h" lies flat (u across x, v along z). */
function fin(pts, thick, hex, m, plane = "v") {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v))), { depth: thick, bevelEnabled: false, curveSegments: 3 });
  g.translate(0, 0, -thick / 2);
  if (plane === "v") g.rotateY(-Math.PI / 2);
  else g.rotateX(Math.PI / 2);
  return solid(g, hex, m);
}
const ball = (r, hex, x, y, z, sx = 1, sy = sx, sz = sx, seg = 10) => solid(new THREE.SphereGeometry(r, seg, Math.max(4, Math.round(seg * 0.7))), hex, M4(x, y, z, 0, 0, 0, sx, sy, sz));
/** A tapering limb through points (r0 at the first, r1 at the last). */
function chain(pts, r0, r1, hex, seg = 6) {
  const out = [], up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], d = new THREE.Vector3().subVectors(b, a), L = d.length();
    const ra = r0 + ((r1 - r0) * i) / (pts.length - 1), rb = r0 + ((r1 - r0) * (i + 1)) / (pts.length - 1);
    const g = new THREE.CylinderGeometry(rb, ra, L, seg, 1, true);
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(1, 1, 1)));
    out.push(solid(g, hex));
    if (i) out.push(ball(ra, hex, a.x, a.y, a.z, 1, 1, 1, 6));
  }
  return out;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function eyes(parts, x, y, z, r, iris = null) {
  for (const s of [-1, 1]) {
    parts.push(ball(r, "#0a0a12", s * x, y, z, 1, 1, 1, 8));
    if (iris) parts.push(ball(r * 1.12, iris, s * x * 0.985, y, z - r * 0.25, 1, 1, 0.5, 8));
    parts.push(ball(r * 0.32, "#ffffff", s * (x + r * 0.55), y + r * 0.45, z + r * 0.4, 1, 1, 1, 4));
  }
}
const merge = (parts) => mergeGeometries(parts, false);
/** Countershading: dark over light below a wavy line at y0 (soft m wide). */
const shade = (top, belly, y0, soft, wave = null) => (x, y, z) => mixC(C(top), C(belly), sm(y0 + soft, y0 - soft, y - (wave ? wave(x, z) : 0)));

// Each builder: { geo, glow?, anim: { kind, A, F, W, Z }, mat?: { ... } }. Z: (where the bend starts, where it ends).
const BUILD = {
  dolphin() {
    const top = C("#5a6f8e"), belly = C("#eef2f8"), cape = C("#45577a");
    const col = (x, y, z) => {
      const b = sm(0.02, -0.12, y + 0.06 * Math.sin(z * 2.2));
      return mixC(y > 0.12 && z < 0.6 && z > -0.6 ? cape : top, belly, b);
    };
    const p = [lathe([[-1.3, 0], [-1.22, 0.05], [-1.0, 0.085], [-0.7, 0.16], [-0.3, 0.25], [0.1, 0.29], [0.45, 0.27], [0.75, 0.21], [0.92, 0.17], [1.0, 0.11], [1.06, 0.07], [1.22, 0.05], [1.3, 0.02], [1.31, 0]], { sx: 0.86, col, dy: (z) => (z > 0.92 ? -0.05 : 0) })];
    p.push(fin([[-0.28, 0], [0.12, 0], [-0.02, 0.2], [-0.2, 0.32], [-0.26, 0.3]], 0.04, "#4e6385", M4(0, 0.24, -0.05)));
    for (const s of [-1, 1]) p.push(fin([[0, 0.08], [0.06, -0.06], [s * 0.34, -0.26], [s * 0.3, -0.18]].map(([u, v]) => [Math.abs(u) * s, v]), 0.03, "#4e6385", M4(s * 0.2, -0.13, 0.52, 0, 0, -s * 0.45), "h"));
    p.push(fin([[0, 0.06], [0.44, -0.1], [0.4, -0.2], [0.12, -0.1], [0, -0.13], [-0.12, -0.1], [-0.4, -0.2], [-0.44, -0.1]], 0.035, "#4e6385", M4(0, 0, -1.25), "h"));
    eyes(p, 0.16, 0.02, 0.86, 0.022);
    return { geo: merge(p), anim: { kind: "fluke", A: 0.2, F: 2.4, W: 1.6, Z: [0.35, -1.3] } };
  },
  orca() {
    const L = 7 / 2.6;
    const col = (x, y, z) => {
      const zn = z / L;
      if (y < -0.02 - 0.12 * Math.sin(zn * 2.4 + 0.4) && zn > -0.75) return C("#f4f6fa"); // the white belly sweeping up behind
      if (zn > 0.68 && zn < 0.9 && y > 0.06 && y < 0.2 && Math.abs(x) > 0.18) return C("#f4f6fa"); // the eye patch
      if (zn > -0.25 && zn < 0.05 && y > 0.25) return C("#8a8f9c"); // the saddle behind the fin
      return C("#111019");
    };
    const p = [lathe([[-1.3, 0], [-1.22, 0.06], [-1.0, 0.11], [-0.7, 0.2], [-0.3, 0.29], [0.1, 0.32], [0.45, 0.3], [0.8, 0.24], [1.05, 0.15], [1.22, 0.07], [1.3, 0]].map(([z, r]) => [z * L, r * L]), { sx: 0.85, col })];
    p.push(fin([[-0.5, 0], [0.5, 0], [-0.05, 1.5], [-0.25, 1.55]], 0.08, "#111019", M4(0, 0.78, -0.1)));
    for (const s of [-1, 1]) p.push(fin([[0, 0.25], [s * 0.15, -0.2], [s * 0.85, -0.55], [s * 0.85, -0.25]], 0.08, "#111019", M4(s * 0.55, -0.42, 1.4, 0, 0, -s * 0.4), "h"));
    p.push(fin([[0, 0.15], [1.15, -0.3], [1.0, -0.55], [0.3, -0.3], [0, -0.35], [-0.3, -0.3], [-1.0, -0.55], [-1.15, -0.3]], 0.08, "#111019", M4(0, 0, -3.4), "h"));
    eyes(p, 0.45, 0.07, 2.35, 0.045);
    return { geo: merge(p), anim: { kind: "fluke", A: 0.45, F: 1.6, W: 0.55, Z: [1, -3.5] }, mat: { rim: PAL.lime, rimStrength: 0.22 } };
  },
  humpback() {
    const L = 14;
    const col = (x, y, z) => {
      const zn = z / L;
      if (y < -0.25 && zn > 0.05) return Math.sin(x * 22) > 0.35 ? C("#c9cdd6") : C("#e6e9ef"); // the throat grooves
      return mixC(C("#232a3c"), C("#4d566d"), sm(0.2, -0.6, y));
    };
    const prof = [[-0.5, 0], [-0.47, 0.025], [-0.4, 0.045], [-0.25, 0.085], [-0.05, 0.12], [0.12, 0.13], [0.28, 0.12], [0.4, 0.095], [0.47, 0.065], [0.5, 0.03], [0.505, 0]].map(([z, r]) => [z * L, r * L]);
    const p = [lathe(prof, { seg: 18, sx: 0.95, sy: 0.85, col, dy: (z) => (z > 0.3 * L ? -0.25 : 0) })];
    for (let i = 0; i < 9; i++) p.push(ball(0.12, "#2c3448", (i % 3 - 1) * 0.35, 1.25 - Math.abs(i % 3 - 1) * 0.2, L * 0.36 + Math.floor(i / 3) * 0.55)); // the knobs on its head
    p.push(fin([[-0.6, 0], [0.5, 0], [0.1, 0.45], [-0.3, 0.5]], 0.15, "#232a3c", M4(0, 1.35, -L * 0.18)));
    for (const s of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 8; i++) pts.push([s * i * 0.55, 0.32 - i * 0.04 + (i % 2) * 0.06]); // a knobbly leading edge
      for (let i = 8; i >= 0; i--) pts.push([s * i * 0.55, -0.25 - i * 0.05]);
      p.push(fin(pts, 0.14, "#dfe3ea", M4(s * 1.2, -0.9, L * 0.17, 0, s * 0.4, -s * 0.35), "h"));
    }
    p.push(fin([[0, 0.3], [2.2, -0.4], [2.0, -0.9], [0.5, -0.55], [0, -0.65], [-0.5, -0.55], [-2.0, -0.9], [-2.2, -0.4]], 0.14, "#232a3c", M4(0, 0, -L * 0.49), "h"));
    eyes(p, 1.52, -0.35, L * 0.27, 0.08);
    return { geo: merge(p), anim: { kind: "fluke", A: 0.9, F: 0.7, W: 0.3, Z: [2, -7] } };
  },
  turtle() {
    const scute = (x, y, z) => {
      // the shell's plates: a lime seam where the cells meet (the Send touch), olive and brown inside
      const a = Math.atan2(x, z), r = Math.hypot(x, z);
      const cell = Math.abs(Math.sin(a * 4)) < 0.12 || Math.abs(Math.sin(r * 15)) < 0.1;
      return cell ? C(PAL.lime) : mixC(C("#5d6a2c"), C("#7a5530"), 0.5 + 0.5 * Math.sin(a * 7 + r * 9));
    };
    const shell = bare(new THREE.SphereGeometry(0.36, 18, 10, 0, TAU, 0, Math.PI / 2));
    shell.applyMatrix4(M4(0, 0, 0, 0, 0, 0, 1, 0.42, 1.25));
    const sp = shell.attributes.position, sc = [];
    for (let i = 0; i < sp.count; i++) sc.push(...scute(sp.getX(i), sp.getY(i), sp.getZ(i)));
    shell.setAttribute("color", new THREE.Float32BufferAttribute(sc, 3));
    const p = [shell, ball(0.35, "#e7d9a2", 0, 0, 0, 1, 0.12, 1.24, 14)];
    p.push(ball(0.11, "#7d8a52", 0, 0.02, 0.5, 1, 0.82, 1.3, 10)); // the head
    p.push(ball(0.05, "#6b4f2d", 0, -0.01, 0.62, 1, 0.6, 1, 6)); // the beak
    eyes(p, 0.07, 0.05, 0.56, 0.016);
    for (const s of [-1, 1]) {
      p.push(fin([[0, 0.08], [s * 0.18, 0.06], [s * 0.6, -0.12], [s * 0.55, -0.2], [s * 0.15, -0.06], [0, -0.05]], 0.03, "#7d8a52", M4(s * 0.26, -0.02, 0.28), "h"));
      p.push(fin([[0, 0.04], [s * 0.16, 0], [s * 0.2, -0.12], [0, -0.07]], 0.03, "#7d8a52", M4(s * 0.18, -0.02, -0.36), "h"));
    }
    return { geo: merge(p), anim: { kind: "flipper", A: 0.16, F: 1.6, Z: [0.62, 0.25] } };
  },
  jelly() {
    const bell = new THREE.LatheGeometry([0, 0.05, 0.11, 0.16, 0.2, 0.23, 0.25, 0.24].map((r, i, a) => new THREE.Vector2(r + 0.0001, 0.2 - (i / (a.length - 1)) ** 1.6 * 0.24)), 18);
    const p = [solid(bell, "#ff9fe6")];
    p.push(ball(0.1, "#ff5fd2", 0, 0.06, 0, 1, 0.5, 1, 10)); // the glowing core
    for (let i = 0; i < 4; i++) {
      // the frilly oral arms
      const a = (i / 4) * TAU + 0.4;
      const pts = [0, 1, 2, 3, 4].map((k) => V(Math.sin(a) * 0.05 + Math.sin(k * 1.3 + i) * 0.03, -0.03 - k * 0.11, Math.cos(a) * 0.05 + Math.cos(k * 1.1 + i) * 0.03));
      p.push(...chain(pts, 0.035, 0.012, "#ffc0ee", 5));
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU, r = 0.23;
      p.push(...chain([V(Math.sin(a) * r, -0.03, Math.cos(a) * r), V(Math.sin(a) * r * 0.95, -0.4, Math.cos(a) * r * 0.95), V(Math.sin(a) * r * 0.9, -0.8, Math.cos(a) * r * 0.9)], 0.006, 0.003, "#ffd7f4", 3));
    }
    return { geo: merge(p), anim: { kind: "jelly", A: 0.14, F: 1.8, Z: [0.2, -0.04] }, mat: { opacity: 0.72, emissive: "#ff3fc8", ei: 0.45, rim: PAL.cyan, rimStrength: 0.6, side: THREE.DoubleSide } };
  },
  manta() {
    const col = (x, y, z) => {
      if (y < 0) return Math.sin(x * 9) * Math.sin(z * 7) > 0.85 ? C("#3a3a48") : C("#f1f3f8"); // the belly's spots
      if (y > 0 && Math.abs(x) > 0.35 && Math.abs(x) < 1.3 && z > 0.05 && z < 0.55 - Math.abs(x) * 0.25) return C("#e9ecf2"); // the shoulder chevrons
      return C("#15141e");
    };
    const prof = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14, z = -0.9 + 1.75 * t, r = t < 0.55 ? 2.5 * Math.pow(t / 0.55, 0.9) : 2.5 * Math.pow(1 - (t - 0.55) / 0.45, 1.4) + 0.32 * (t > 0.8 ? 1 : 0) * 0;
      prof.push([z, Math.max(0.0001, r)]);
    }
    prof[prof.length - 1][1] = 0.38;
    prof.push([0.86, 0]);
    const p = [lathe(prof, { seg: 22, sx: 1, sy: 0.07, col })];
    for (const s of [-1, 1]) p.push(fin([[0, 0], [s * 0.12, 0], [s * 0.1, 0.42], [s * 0.02, 0.38]], 0.05, "#15141e", M4(s * 0.32, 0, 0.78, -0.2, 0, 0), "h")); // the cephalic fins
    p.push(...chain([V(0, 0, -0.85), V(0, 0, -1.6), V(0, 0.02, -2.2)], 0.03, 0.008, "#15141e", 4));
    eyes(p, 0.36, 0.03, 0.66, 0.035);
    return { geo: merge(p), anim: { kind: "wing", A: 0.55, F: 0.9, Z: [2.5, 0] }, mat: { rimStrength: 0.4 } };
  },
  whaleshark() {
    const L = 10;
    const col = (x, y, z, a) => {
      if (y < -0.15) return C("#e8ecf3");
      const spot = Math.abs(Math.sin(z * 3.1)) < 0.42 && Math.abs(Math.sin(a * 11 + Math.floor(z * 3.1 / Math.PI) * 1.3)) < 0.42;
      const line = Math.abs(Math.sin(z * 1.55)) < 0.07 && y > 0;
      return spot || line ? C(PAL.diamond) : C("#344a6a");
    };
    const prof = [[-0.5, 0], [-0.45, 0.02], [-0.32, 0.05], [-0.12, 0.085], [0.08, 0.1], [0.28, 0.1], [0.42, 0.085], [0.49, 0.06], [0.505, 0]].map(([z, r]) => [z * L, r * L]);
    const p = [lathe(dense(prof, 44), { seg: 36, sx: 1.18, sy: 0.85, col })];
    p.push(solid(new THREE.BoxGeometry(1.4, 0.08, 0.2), "#0d0d18", M4(0, -0.08, L * 0.5 - 0.02))); // the wide mouth
    p.push(fin([[-0.6, 0], [0.5, 0], [-0.2, 0.95], [-0.45, 0.95]], 0.1, "#344a6a", M4(0, 0.82, -0.6)));
    p.push(fin([[-0.25, 0], [0.2, 0], [-0.15, 0.35]], 0.07, "#344a6a", M4(0, 0.4, -3.1)));
    for (const s of [-1, 1]) p.push(fin([[0, 0.3], [s * 0.2, -0.2], [s * 1.5, -0.7], [s * 1.4, -0.4]], 0.09, "#344a6a", M4(s * 1.0, -0.5, 2.0, 0, 0, -s * 0.35), "h"));
    p.push(fin([[0, 0.25], [-0.2, 0.25], [-0.9, 2.1], [-0.6, 2.1], [0.15, 0.15], [0.15, -0.1], [-0.4, -1.2], [-0.6, -1.15], [-0.25, -0.1]], 0.1, "#344a6a", M4(0, 0, -4.9)));
    eyes(p, 1.0, 0.18, L * 0.42, 0.05);
    return { geo: merge(p), anim: { kind: "fish", A: 0.6, F: 0.8, W: 0.35, Z: [0.5, -5.2] } };
  },
  puffer() {
    const col = (x, y, z) => (y < -0.03 ? C("#f6f1dc") : Math.sin(x * 60) * Math.sin(z * 55) > 0.6 ? C("#6b4a1f") : C("#e3c25a"));
    const p = [lathe([[-0.17, 0], [-0.15, 0.05], [-0.08, 0.1], [0.02, 0.12], [0.1, 0.105], [0.15, 0.07], [0.175, 0.03], [0.18, 0]], { sx: 0.95, col })];
    for (let i = 0; i < 36; i++) {
      const a = (i * 2.4) % TAU, b = Math.acos(1 - (2 * (i + 0.5)) / 36), d = V(Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a));
      if (d.z < -0.7) continue;
      const g = new THREE.ConeGeometry(0.008, 0.035, 4).translate(0, 0.0175, 0).applyMatrix4(new THREE.Matrix4().compose(d.clone().multiplyScalar(0.1), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d), V(1, 1, 1)));
      p.push(solid(g, "#f8ecc4"));
    }
    p.push(fin([[0, 0.06], [-0.02, 0.06], [-0.09, 0.08], [-0.09, -0.08], [-0.02, -0.06], [0, -0.06]], 0.01, "#d8b24a", M4(0, 0, -0.16)));
    eyes(p, 0.07, 0.035, 0.105, 0.022, "#ffd23a");
    return { geo: merge(p), anim: { kind: "fish", A: 0.03, F: 6, W: 12, Z: [0, -0.2] } };
  },
  clownfish() {
    const L = 0.14, z0 = -L / 2;
    const col = (x, y, z) => {
      const t = (z - z0) / L;
      for (const [c, w] of [[0.7, 0.045], [0.44, 0.055], [0.1, 0.028]]) {
        const d = Math.abs(t - c);
        if (d < w) return C("#ffffff");
        if (d < w + 0.022) return C("#120d10");
      }
      return C(PAL.orange);
    };
    const p = [lathe(dense([[-0.07, 0], [-0.065, 0.012], [-0.04, 0.026], [0.0, 0.032], [0.035, 0.03], [0.06, 0.018], [0.07, 0]], 34), { sx: 0.55, col })];
    p.push(fin([[-0.05, 0], [0.03, 0], [0.0, 0.02], [-0.045, 0.018]], 0.004, PAL.orange, M4(0, 0.028, 0)));
    p.push(fin([[0, 0.02], [-0.035, 0.03], [-0.035, -0.03], [0, -0.02]], 0.004, "#ff7a1a", M4(0, 0, -0.065)));
    eyes(p, 0.014, 0.008, 0.045, 0.006, "#ffb340");
    return { geo: merge(p), anim: { kind: "fish", A: 0.012, F: 9, W: 30, Z: [0.0, -0.08] } };
  },
  seahorse() {
    // the body down one curve: the neck arching back, the belly bulging forward, the tail curling under (and its rings)
    const curve = new THREE.CatmullRomCurve3([V(0, 0.155, -0.005), V(0, 0.12, -0.022), V(0, 0.075, 0.004), V(0, 0.025, 0.02), V(0, -0.025, 0.012), V(0, -0.07, -0.006), V(0, -0.11, -0.016), V(0, -0.135, 0.0), V(0, -0.128, 0.022), V(0, -0.11, 0.024), V(0, -0.1, 0.01)]);
    const rOf = (t) => (t < 0.12 ? 0.016 + t * 0.06 : t < 0.42 ? 0.024 + 0.008 * Math.sin(((t - 0.12) / 0.3) * Math.PI) : Math.max(0.004, 0.024 * (1 - (t - 0.42) / 0.6)));
    const p = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, q = curve.getPoint(t);
      p.push(ball(rOf(t), i % 4 === 0 ? "#e09a2e" : PAL.gold, q.x, q.y, q.z, 0.8, 1, 1, 8));
    }
    p.push(ball(0.026, PAL.gold, 0, 0.17, 0.012, 0.85, 0.9, 1.1, 8)); // the head
    p.push(...chain([V(0, 0.17, 0.03), V(0, 0.165, 0.075)], 0.008, 0.006, "#e09a2e", 5)); // the snout
    p.push(ball(0.01, "#e09a2e", 0, 0.2, 0.0, 1, 1, 1, 5)); // the coronet
    p.push(fin([[0.0, 0], [0.03, 0], [0.02, 0.025], [0.005, 0.02]], 0.003, "#ffe29a", M4(0, 0.0, -0.035, 0, 0, 0)));
    eyes(p, 0.016, 0.178, 0.02, 0.006);
    return { geo: merge(p), anim: { kind: "fish", A: 0.004, F: 14, W: 60, Z: [0.0, -0.06] } };
  },
  stingray() {
    const col = (x, y, z) => (y < 0 ? C("#efeef3") : Math.sin(x * 14 + 1.3) * Math.sin(z * 13) > 0.8 ? C("#3e3550") : C("#8a7a9c"));
    const prof = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      prof.push([-0.45 + 0.9 * t, Math.max(0.0001, 0.55 * Math.sin(Math.PI * t) ** 0.7)]);
    }
    const p = [lathe(prof, { seg: 20, sx: 1, sy: 0.12, col })];
    p.push(...chain([V(0, 0, -0.42), V(0, 0, -0.8), V(0, 0.01, -1.15)], 0.03, 0.006, "#5d5070", 4));
    p.push(solid(new THREE.ConeGeometry(0.012, 0.09, 4).rotateX(-Math.PI / 2), "#2b2436", M4(0, 0.02, -0.72)));
    eyes(p, 0.08, 0.05, 0.18, 0.015);
    return { geo: merge(p), anim: { kind: "wing", A: 0.06, F: 1.4, Z: [0.55, 0] } };
  },
  starfish() {
    const p = [ball(0.07, "#ff6f4a", 0, 0.012, 0, 1, 0.35, 1, 10)];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU, d = V(Math.sin(a), 0, Math.cos(a));
      const g = lathe([[0, 0.045], [0.06, 0.04], [0.12, 0.028], [0.16, 0.014], [0.17, 0]], { seg: 8, sy: 0.45, col: (x, y, z) => (Math.sin(z * 120) * Math.sin(x * 120) > 0.7 ? C("#ffd1a6") : C(i % 2 ? "#ff6f4a" : "#ff5a5f")) });
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(a));
      p.push(g);
      void d;
    }
    return { geo: merge(p), anim: { kind: "still", A: 0.02, F: 0.5, Z: [0.17, 0] } };
  },
  crab() {
    const red = "#e0472f", dark = "#a8301f";
    const p = [ball(0.13, red, 0, 0.06, 0, 1.25, 0.42, 1, 12), ball(0.1, "#f2b39a", 0, 0.035, 0, 1.15, 0.3, 0.9, 10)];
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const z = 0.06 - k * 0.045;
        p.push(...chain([V(s * 0.13, 0.05, z), V(s * 0.22, 0.09, z - 0.01), V(s * 0.28, 0.0, z - 0.02)], 0.014, 0.007, dark, 4));
      }
      p.push(...chain([V(s * 0.12, 0.06, 0.08), V(s * 0.17, 0.07, 0.16), V(s * 0.16, 0.07, 0.22)], 0.018, 0.022, red, 5)); // the arm
      p.push(ball(0.04, red, s * 0.16, 0.075, 0.25, 0.8, 0.7, 1.25, 8)); // the claw
      p.push(solid(new THREE.ConeGeometry(0.012, 0.05, 5).rotateX(Math.PI / 2), "#2a1410", M4(s * 0.15, 0.065, 0.3, 0, s * 0.25, 0)));
      p.push(...chain([V(s * 0.035, 0.08, 0.11), V(s * 0.04, 0.12, 0.12)], 0.006, 0.005, red, 4)); // the eye stalks
      p.push(ball(0.012, "#0a0a12", s * 0.04, 0.125, 0.12, 1, 1, 1, 6));
    }
    return { geo: merge(p), anim: { kind: "legs", A: 0.012, F: 9, Z: [0.3, 0.13] } };
  },
  greatwhite() {
    const L = 5;
    const col = shade("#6c7d90", "#f3f5f8", -0.05, 0.03, (x, z) => 0.06 * Math.sin(z * 3.1) + 0.03 * Math.sin(z * 7.3));
    const gills = (x, y, z, a) => (z > 0.95 && z < 1.32 && Math.abs(Math.sin(z * 45)) < 0.16 && Math.abs(y) < 0.18 && Math.abs(x) > 0.25 ? C("#3b4656") : col(x, y, z));
    const prof = [[-2.5, 0], [-2.35, 0.08], [-2.0, 0.14], [-1.4, 0.3], [-0.6, 0.48], [0.2, 0.55], [0.9, 0.5], [1.5, 0.38], [2.0, 0.24], [2.35, 0.1], [2.5, 0]];
    const p = [lathe(prof, { seg: 18, sx: 0.82, col: gills, dy: (z) => (z > 1.8 ? -0.06 : 0) })];
    p.push(fin([[-0.45, 0], [0.4, 0], [-0.15, 0.7], [-0.32, 0.72]], 0.07, "#62738a", M4(0, 0.48, 0.15)));
    p.push(fin([[-0.1, 0], [0.08, 0], [-0.05, 0.14]], 0.03, "#62738a", M4(0, 0.15, -1.75)));
    for (const s of [-1, 1]) p.push(fin([[0, 0.25], [s * 0.1, -0.2], [s * 0.95, -0.55], [s * 0.85, -0.3]], 0.06, "#62738a", M4(s * 0.42, -0.25, 0.75, 0, 0, -s * 0.45), "h"));
    p.push(fin([[0.2, 0.1], [-0.05, 0.15], [-0.6, 1.05], [-0.4, 1.08], [0.25, 0.05], [0.25, -0.05], [-0.4, -0.9], [-0.6, -0.86], [-0.05, -0.12]], 0.07, "#62738a", M4(0, 0, -2.45)));
    eyes(p, 0.25, 0.1, 1.7, 0.035);
    return { geo: merge(p), anim: { kind: "fish", A: 0.32, F: 1.3, W: 0.9, Z: [0.6, -2.6] }, mat: { rimStrength: 0.25 } };
  },
  hammerhead() {
    const col = shade("#857a68", "#f0eee8", -0.04, 0.03);
    const prof = [[-1.8, 0], [-1.65, 0.05], [-1.3, 0.1], [-0.7, 0.24], [0, 0.32], [0.6, 0.28], [1.1, 0.19], [1.45, 0.12], [1.55, 0.06], [1.6, 0]];
    const p = [lathe(prof, { seg: 16, sx: 0.8, col })];
    p.push(ball(0.5, "#8c826f", 0, 0.0, 1.55, 1, 0.12, 0.32, 14)); // the cephalofoil
    for (const s of [-1, 1]) p.push(ball(0.035, "#0a0a12", s * 0.49, 0.0, 1.55, 1, 1, 1, 6));
    p.push(fin([[-0.35, 0], [0.3, 0], [-0.02, 0.62], [-0.2, 0.66]], 0.05, "#7d7260", M4(0, 0.28, 0.05)));
    for (const s of [-1, 1]) p.push(fin([[0, 0.18], [s * 0.08, -0.15], [s * 0.6, -0.38], [s * 0.55, -0.2]], 0.04, "#7d7260", M4(s * 0.26, -0.18, 0.55, 0, 0, -s * 0.4), "h"));
    p.push(fin([[0.12, 0.06], [-0.05, 0.1], [-0.55, 0.85], [-0.35, 0.86], [0.15, 0.03], [0.15, -0.03], [-0.25, -0.4], [-0.4, -0.38], [-0.05, -0.08]], 0.05, "#7d7260", M4(0, 0, -1.75)));
    return { geo: merge(p), anim: { kind: "fish", A: 0.25, F: 1.5, W: 1.2, Z: [0.4, -1.9] } };
  },
  octopus() {
    const base = "#c43a62", dark = "#7e1f45";
    const mott = (x, y, z) => (Math.sin(x * 30) * Math.sin(y * 27) * Math.sin(z * 33) > 0.25 ? C(dark) : C(base));
    const mantle = bare(new THREE.SphereGeometry(0.2, 16, 12));
    mantle.applyMatrix4(M4(0, 0.3, -0.14, -0.55, 0, 0, 1, 1.35, 1));
    const mp = mantle.attributes.position, mc = [];
    for (let i = 0; i < mp.count; i++) mc.push(...mott(mp.getX(i), mp.getY(i), mp.getZ(i)));
    mantle.setAttribute("color", new THREE.Float32BufferAttribute(mc, 3));
    const p = [mantle, ball(0.15, base, 0, 0.14, 0.04, 1.1, 0.8, 1, 12)];
    eyes(p, 0.11, 0.2, 0.1, 0.03, "#ffcf5a");
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2, d = V(Math.sin(a), 0, Math.cos(a));
      const pts = [0, 1, 2, 3, 4, 5].map((k) => {
        const r = 0.08 + k * 0.13, curl = k > 3 ? (k - 3) * 0.05 : 0;
        return V(d.x * r - d.z * curl, 0.07 + (k === 0 ? 0.04 : 0) + curl * 0.8, d.z * r + d.x * curl);
      });
      p.push(...chain(pts, 0.05, 0.008, i % 2 ? base : "#d24a70", 6));
    }
    return { geo: merge(p), anim: { kind: "arms", A: 0.06, F: 1.1, Z: [0.75, 0.15] } };
  },
  lobster() {
    const blue = "#24439a", blue2 = "#3b66c8";
    const p = [ball(0.09, blue, 0, 0.06, 0.08, 0.85, 0.75, 1.5, 12)];
    for (let k = 0; k < 5; k++) p.push(ball(0.065 - k * 0.006, k % 2 ? blue : blue2, 0, 0.055 - k * 0.004, -0.06 - k * 0.055, 1.05, 0.6, 0.75, 10)); // the tail's segments
    p.push(fin([[0, 0.02], [0.08, -0.05], [0.04, -0.09], [0, -0.07], [-0.04, -0.09], [-0.08, -0.05]], 0.008, blue2, M4(0, 0.04, -0.33), "h")); // the fan
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) p.push(...chain([V(s * 0.05, 0.04, 0.12 - k * 0.04), V(s * 0.13, 0.06, 0.1 - k * 0.045), V(s * 0.17, 0, 0.08 - k * 0.05)], 0.008, 0.004, blue, 3));
      p.push(...chain([V(s * 0.05, 0.06, 0.2), V(s * 0.11, 0.07, 0.3), V(s * 0.12, 0.07, 0.38)], 0.016, 0.02, blue, 5));
      p.push(ball(0.045, blue2, s * 0.12, 0.07, 0.45, 0.8, 0.55, 1.5, 8)); // the crusher and the cutter
      p.push(...chain([V(s * 0.02, 0.09, 0.2), V(s * 0.12, 0.16, 0.45), V(s * 0.28, 0.14, 0.75)], 0.005, 0.002, "#c8532f", 3)); // the antennae
      p.push(ball(0.012, "#0a0a12", s * 0.03, 0.1, 0.2, 1, 1, 1, 5));
    }
    return { geo: merge(p), anim: { kind: "legs", A: 0.01, F: 8, Z: [0.3, 0.1] } };
  },
  squid() {
    const col = (x, y, z) => mixC(C("#ff8fb8"), C("#ffe1ec"), sm(0.05, -0.08, y));
    const p = [lathe([[-0.28, 0.0], [-0.26, 0.05], [-0.15, 0.075], [0.1, 0.08], [0.35, 0.06], [0.55, 0.03], [0.64, 0]], { sx: 1, col })];
    p.push(fin([[0, 0.18], [0.16, 0.0], [0, -0.05], [-0.16, 0.0]], 0.01, "#ff9fc4", M4(0, 0, 0.47), "h"));
    p.push(ball(0.075, "#ff8fb8", 0, 0, -0.32, 1, 0.9, 1.1, 10)); // the head
    eyes(p, 0.07, 0.015, -0.3, 0.032, "#2af0ff");
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU, long = i === 2 || i === 7, L = long ? 0.95 : 0.5;
      p.push(...chain([V(Math.sin(a) * 0.04, Math.cos(a) * 0.04, -0.38), V(Math.sin(a) * 0.06, Math.cos(a) * 0.06, -0.38 - L * 0.5), V(Math.sin(a) * 0.05, Math.cos(a) * 0.05, -0.38 - L)], 0.014, long ? 0.012 : 0.004, "#ffb3cf", 4));
    }
    // the photophores: glowing cyan spots down the mantle
    const glow = [];
    for (let i = 0; i < 12; i++) {
      const a = (i * 2.4) % TAU, z = -0.2 + (i / 12) * 0.7, r = 0.075 - Math.max(0, z - 0.1) * 0.08;
      glow.push(ball(0.009, "#ffffff", Math.sin(a) * r, Math.cos(a) * r, z, 1, 1, 1, 5));
    }
    return { geo: merge(p), glow: merge(glow), glowColor: PAL.cyan, anim: { kind: "squid", A: 0.05, F: 2.2, Z: [0.64, -0.38] }, mat: { rim: PAL.magenta, rimStrength: 0.35 } };
  },
  angler() {
    const col = (x, y, z) => mixC(C("#2a1f3a"), C("#493a5c"), sm(0.1, -0.2, y));
    const p = [lathe([[-0.42, 0], [-0.38, 0.06], [-0.2, 0.17], [0.0, 0.26], [0.18, 0.27], [0.3, 0.22], [0.38, 0.12], [0.42, 0]], { seg: 16, sx: 0.9, col, dy: (z) => (z > 0.2 ? 0.03 : 0) })];
    p.push(solid(new THREE.BoxGeometry(0.34, 0.05, 0.1), "#0b0810", M4(0, -0.06, 0.39))); // the gape
    for (let i = 0; i < 9; i++) {
      const x = -0.15 + i * 0.0375;
      p.push(solid(new THREE.ConeGeometry(0.008, 0.05, 4), "#f4f1ea", M4(x, -0.035, 0.42, Math.PI, 0, 0)));
      p.push(solid(new THREE.ConeGeometry(0.007, 0.04, 4), "#f4f1ea", M4(x + 0.018, -0.085, 0.42)));
    }
    p.push(fin([[-0.15, 0], [0.12, 0], [-0.1, 0.1]], 0.012, "#2a1f3a", M4(0, 0.24, -0.1)));
    p.push(fin([[0, 0.12], [-0.12, 0.14], [-0.12, -0.14], [0, -0.12]], 0.012, "#2a1f3a", M4(0, 0, -0.4)));
    for (const s of [-1, 1]) p.push(fin([[0, 0.05], [s * 0.1, 0.02], [s * 0.1, -0.06], [0, -0.04]], 0.01, "#3a2e4e", M4(s * 0.22, -0.05, 0.05), "h"));
    p.push(...chain([V(0, 0.24, 0.2), V(0, 0.42, 0.3), V(0, 0.46, 0.46), V(0, 0.4, 0.56)], 0.012, 0.006, "#3a2e4e", 4)); // the illicium
    eyes(p, 0.13, 0.12, 0.3, 0.014);
    return { geo: merge(p), glow: merge([ball(0.035, "#ffffff", 0, 0.38, 0.58, 1, 1, 1, 8)]), glowColor: PAL.acid, anim: { kind: "fish", A: 0.05, F: 2.4, W: 6, Z: [0.0, -0.42] }, mat: { rim: PAL.magenta, rimStrength: 0.4 } };
  },
};
/** A species' shape (tests and the console): { geo, glow?, anim, mat? }. */
export const shapeOf = (id) => BUILD[id]?.() ?? null;
/** The anemone a clownfish family lives in: a soft disc of swaying tentacles with pink tips. */
function anemoneGeo() {
  const p = [ball(0.16, "#7a2a6a", 0, 0.04, 0, 1, 0.35, 1, 10)];
  for (let i = 0; i < 40; i++) {
    const a = i * 2.39996, r = 0.03 + Math.sqrt(i / 40) * 0.15, h = 0.14 + (i % 5) * 0.015;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    p.push(...chain([V(x, 0.05, z), V(x * 1.2, 0.05 + h * 0.6, z * 1.2), V(x * 1.35, 0.05 + h, z * 1.35)], 0.012, 0.009, "#ff9ad8", 4));
    p.push(ball(0.012, PAL.pink, x * 1.35, 0.05 + h, z * 1.35, 1, 1, 1, 4));
  }
  return merge(p);
}

// --- the swimming, in the vertex shader (ph: each animal's own phase; aBeat: how hard it's swimming) ---------------------
const BODY = {
  fish: `float tl = clamp((uZ.x - transformed.z) / (uZ.x - uZ.y), 0.0, 1.0); transformed.x += sin(uTime * uF * aBeat + ph - transformed.z * uW) * uA * tl * tl;`,
  fluke: `float tl = clamp((uZ.x - transformed.z) / (uZ.x - uZ.y), 0.0, 1.0); transformed.y += sin(uTime * uF * aBeat + ph - transformed.z * uW) * uA * tl * tl;`,
  wing: `float wg = clamp(abs(transformed.x) / uZ.x, 0.0, 1.0); transformed.y += sin(uTime * uF * aBeat + ph - wg * 1.6 - transformed.z * 0.6) * uA * wg * wg;`,
  flipper: `float wg = clamp((abs(transformed.x) - uZ.y) / (uZ.x - uZ.y), 0.0, 1.0); float fr = transformed.z > 0.0 ? 1.0 : 0.35; float sw = sin(uTime * uF * aBeat + ph); transformed.y += sw * uA * wg * fr; transformed.z -= cos(uTime * uF * aBeat + ph) * uA * 0.6 * wg * fr;`,
  jelly: `float s = 0.5 + 0.5 * sin(uTime * uF * aBeat + ph); if (transformed.y > uZ.y) { float bk = smoothstep(uZ.y, uZ.x, transformed.y); transformed.xz *= 1.0 - uA * s * (1.0 - bk * 0.6); transformed.y += 0.025 * s; } else { float d = uZ.y - transformed.y; transformed.x += sin(uTime * 1.3 + ph + d * 4.0) * 0.06 * d; transformed.z += cos(uTime * 1.1 + ph + d * 3.5) * 0.06 * d; transformed.xz *= 1.0 + 0.2 * s * min(d, 0.3); }`,
  arms: `float r = length(transformed.xz); float w = smoothstep(uZ.y, uZ.x, r); float an = atan(transformed.z, transformed.x); transformed.y += (0.5 + 0.5 * sin(uTime * uF * aBeat + ph + an * 3.0 - r * 6.0)) * uA * w * 1.6; transformed.xz *= 1.0 - 0.07 * w * sin(uTime * uF * 0.7 + ph + an * 2.0);`,
  squid: `float tl = clamp((uZ.y - transformed.z) / 0.9, 0.0, 1.0); transformed.x += sin(uTime * uF * aBeat + ph + transformed.z * 6.0) * uA * tl * 1.4; transformed.y += cos(uTime * uF * 0.8 * aBeat + ph + transformed.z * 5.0) * uA * tl; float fn = smoothstep(0.35, 0.64, transformed.z) * step(0.05, abs(transformed.x)); transformed.y += sin(uTime * 5.0 * aBeat + ph - abs(transformed.x) * 20.0) * 0.02 * fn;`,
  legs: `float lg = step(uZ.y, abs(transformed.x)) * step(transformed.y, 0.08); transformed.y += max(0.0, sin(uTime * uF * aBeat + ph + transformed.z * 30.0 + sign(transformed.x) * 1.6)) * uA * lg * aBeat;`,
  still: `float r = length(transformed.xz); transformed.y += (0.5 + 0.5 * sin(uTime * uF + ph + atan(transformed.z, transformed.x) * 2.0)) * uA * smoothstep(0.08, uZ.x, r);`,
};
function seaMat(kind, uTime, anim, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: opts.rough ?? 0.34, metalness: 0.04, transparent: Boolean(opts.opacity), opacity: opts.opacity ?? 1, depthWrite: !opts.opacity, emissive: new THREE.Color(opts.emissive ?? 0), emissiveIntensity: opts.ei ?? 1, side: opts.side ?? THREE.FrontSide });
  m.name = `Toy_deep_${kind}`;
  withRim(m, opts.rim ?? PAL.cyan, opts.rimStrength ?? 0.3, 3);
  const rim = m.onBeforeCompile;
  const U = { uTime, uA: { value: anim.A }, uF: { value: anim.F }, uW: { value: anim.W ?? 1 }, uZ: { value: new THREE.Vector2(...(anim.Z ?? [1, -1])) } };
  m.onBeforeCompile = (sh, r) => {
    rim(sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uA;\nuniform float uF;\nuniform float uW;\nuniform vec2 uZ;\nattribute float aBeat;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nfloat ph = float(gl_InstanceID) * 2.39996;\n${BODY[kind]}`);
  };
  m.customProgramCacheKey = () => `deep-${kind}`;
  return m;
}

/**
 * @param o.ocean   ocean.js's api (surfaceAt, rockAt, fieldMin, splash, bubbles, WATER_Y)
 * @param o.deep    sea/deep.js deepMap (offAt, bedAt, depthAt)
 * @param o.bumps   world.js's meta.bumps, or null: who's riding a jet ski (dolphins keep clear of them; none is solid)
 */
export function createCreatures({ scene, eng, ocean, deep, layout, camera, bumps = null }) {
  const group = new THREE.Group();
  group.name = "deep-sea";
  scene.add(group);
  const uTime = { value: 0 };
  const tier = eng.tier ?? 3;
  const W = ocean.WATER_Y;
  const [bx0, bz0, bx1, bz1] = layout.bounds;
  const [cx, cz] = layout.center ?? [(bx0 + bx1) / 2, (bz0 + bz1) / 2];
  const rnd = rng(Math.floor(hash01("deep-sea", 19) * 1e9));
  const nearBridge = (x, z) =>
    layout.bridges.some((br) => {
      const dx = br.bx - br.ax, dz = br.bz - br.az, t = clamp(((x - br.ax) * dx + (z - br.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(x - (br.ax + dx * t), z - (br.az + dz * t)) < br.width + 4;
    });
  /** Homes for a species: n spots where it fits (species.js homeFits), apart from each other. */
  function homesFor(sp, n) {
    const out = [];
    for (let k = 0; k < 9000 && out.length < n; k++) {
      const x = bx0 - 360 + rnd() * (bx1 - bx0 + 720), z = bz0 - 360 + rnd() * (bz1 - bz0 + 720);
      if (Math.hypot(x - cx, z - cz) > 530 || ocean.fieldMin(x, z) < 4 || nearBridge(x, z)) continue;
      const off = deep.offAt(x, z), depth = deep.depthAt(x, z);
      if (!homeFits(sp, off, depth)) continue;
      const gap = sp.where === "reef" ? 14 : 40;
      if (out.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < gap * gap)) continue;
      out.push({ x, z, depth });
    }
    return out;
  }
  const roam = (sp) => (sp.id === "clownfish" ? 0.9 : sp.bed ? (sp.id === "starfish" ? 0.4 : 9) : sp.where === "reef" ? 7 : sp.where === "shelf" ? 22 : sp.len > 6 ? 140 : 70);

  // --- every species: its mesh and its animals ---------------------------------------------------------------------------
  const kinds = [];
  const anemones = [];
  for (const sp of SPECIES) {
    const b = BUILD[sp.id]();
    const n = countOn(sp, tier), homes = homesFor(sp, Math.ceil(n / sp.group));
    if (!homes.length) continue;
    const geo = b.geo;
    geo.computeBoundingSphere();
    const beat = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1);
    geo.setAttribute("aBeat", beat);
    const mesh = new THREE.InstancedMesh(geo, seaMat(b.anim.kind, uTime, b.anim, b.mat), n);
    mesh.name = `deep-${sp.id}`;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    let glow = null;
    if (b.glow) {
      glow = new THREE.InstancedMesh(b.glow, neon(b.glowColor, 3), n);
      glow.name = `deep-${sp.id}-glow`;
      glow.instanceMatrix = mesh.instanceMatrix; // the same animals
      glow.frustumCulled = false;
      glow.count = 0;
      group.add(glow);
    }
    const all = [];
    for (let i = 0; i < n; i++) {
      const h = homes[Math.floor(i / sp.group) % homes.length];
      const [top, bot] = bandOver(sp, h.depth);
      const a = { sp, i, lead: i % sp.group === 0, leader: null, hx: h.x, hz: h.z, x: h.x + (rnd() - 0.5) * 4, z: h.z + (rnd() - 0.5) * 4, y: 0, yaw: rnd() * TAU, pitch: 0, roll: 0, v: sp.speed, gx: 0, gy: 0, gz: 0, t: 0, s: 0.86 + rnd() * 0.28, beat: 1, puff: 0, mode: 0, modeT: 0, vy: 0, blowT: 30 + rnd() * 50, off: [(rnd() - 0.5) * 2, (rnd() - 0.5), (rnd() - 0.5) * 2], top, bot };
      a.y = sp.bed ? deep.bedAt(a.x, a.z) : W - (top + bot) / 2;
      if (!a.lead) a.leader = all[i - (i % sp.group)];
      all.push(a);
    }
    for (const a of all) pickGoal(a);
    if (sp.id === "clownfish") for (const h of homes) anemones.push({ x: h.x, y: deep.bedAt(h.x, h.z), z: h.z });
    kinds.push({ sp, mesh, glow, beat, all, far2: sp.far * sp.far, shown: 0 });
  }
  // the anemones (still: drawn by distance)
  const anMesh = new THREE.InstancedMesh(anemoneGeo(), withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: new THREE.Color(PAL.pink), emissiveIntensity: 0.12 }), PAL.pink, 0.3), Math.max(1, anemones.length));
  anMesh.name = "deep-anemones";
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), vp = new THREE.Vector3(), vs = new THREE.Vector3();
  anemones.forEach((a, i) => anMesh.setMatrixAt(i, mtx.compose(vp.set(a.x, a.y, a.z), q.identity(), vs.setScalar(1.4))));
  anMesh.count = anemones.length;
  group.add(anMesh);

  // --- the helper pod: three dolphins of the same build, moved by sea/dolphins.js's state ------------------------------
  const dol = kinds.find((k) => k.sp.id === "dolphin");
  const podGeo = (dol?.mesh.geometry ?? BUILD.dolphin().geo).clone();
  const podBeat = new THREE.InstancedBufferAttribute(new Float32Array(3).fill(1), 1);
  podGeo.setAttribute("aBeat", podBeat);
  const podMesh = new THREE.InstancedMesh(podGeo, dol?.mesh.material ?? seaMat("fluke", uTime, BUILD.dolphin().anim), 3);
  podMesh.name = "deep-helper-dolphins";
  podMesh.frustumCulled = false;
  podMesh.count = 0;
  group.add(podMesh);
  const SLOTS = [[-1.7, -0.15, 0.5], [1.7, -0.25, 0.2], [0, -1.4, 1.9]]; // beside you (left, right) and under, ahead (your frame)
  const ASK = [[-1.6, 0.1, 3.4], [1.6, -0.1, 3.2], [0, -0.9, 4.4]]; // in front of you, facing you
  const pod = [0, 1, 2].map((i) => ({ i, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, beat: 1, ph: i * 2.1 }));
  let podState = "away", podT = 0, podFrom = null;
  // everyone riding a jet ski this frame (sea/dolphins.js jetRiders), and where each dolphin dodges them to
  const RIDERS = [], NONE = [], DODGE = pod.map(() => ({})), DODGE_W = {};

  function pickGoal(a) {
    const sp = a.sp, R = roam(sp);
    if (a.leader) {
      a.t = 2 + rnd() * 2;
      return;
    }
    for (let k = 0; k < 12; k++) {
      const ang = rnd() * TAU, r = Math.sqrt(rnd()) * R, x = a.hx + Math.sin(ang) * r, z = a.hz + Math.cos(ang) * r;
      if (ocean.fieldMin(x, z) < 3 || Math.hypot(x - cx, z - cz) > 540) continue;
      const depth = deep.depthAt(x, z);
      if (sp.bed) {
        if (depth < sp.band[0] - 1 || depth > sp.band[1] + 1) continue;
        a.gx = x;
        a.gz = z;
        a.gy = deep.bedAt(x, z);
      } else {
        const [top, bot] = bandOver(sp, depth);
        a.gx = x;
        a.gz = z;
        a.gy = W - (top + rnd() * Math.max(0, bot - top));
      }
      a.t = (sp.bed ? 6 : 10) + rnd() * 14;
      return;
    }
    // nowhere new: back home
    a.gx = a.hx;
    a.gz = a.hz;
    a.gy = sp.bed ? deep.bedAt(a.hx, a.hz) : W - (a.top + a.bot) / 2;
    a.t = 8;
  }

  // --- moving one animal ----------------------------------------------------------------------------------------------------
  function step(a, dt, me, meUnder, reduced, riders) {
    const sp = a.sp;
    a.t -= dt;
    a.modeT = Math.max(0, a.modeT - dt);
    const dmx = me.x - a.x, dmy = me.y - a.y, dmz = me.z - a.z, dMe = Math.hypot(dmx, dmy, dmz);
    let want = sp.speed, turn = sp.len > 6 ? 0.25 : sp.len > 2 ? 0.6 : 1.6;
    // the leader's goal, for the rest of its group (a school, a pod, a family by its anemone)
    if (a.leader) {
      const L = a.leader, sp2 = sp.id === "clownfish" ? 0.25 : sp.len * 1.4;
      a.gx = L.x + a.off[0] * sp2;
      a.gz = L.z + a.off[2] * sp2;
      a.gy = sp.bed ? deep.bedAt(a.gx, a.gz) : clamp(L.y + a.off[1] * sp2 * 0.6, W - a.bot, W - a.top);
      want = Math.max(want, Math.hypot(a.gx - a.x, a.gz - a.z) > sp2 * 2 ? sp.speed * 1.6 : sp.speed);
    } else if (a.t <= 0 || ((a.gx - a.x) ** 2 + (a.gz - a.z) ** 2 < 2.5 && Math.abs(a.gy - a.y) < 1.5)) pickGoal(a);
    // a little character, near a swimmer
    if (meUnder && dMe < 40) {
      switch (sp.id) {
        case "clownfish":
          if (dMe < 2.2) (a.gx = a.leader?.hx ?? a.hx), (a.gz = a.hz), (a.gy = deep.bedAt(a.hx, a.hz) + 0.25), (want = 1.6); // into the anemone
          break;
        case "puffer":
          a.puff += ((dMe < 3 ? 1 : 0) - a.puff) * Math.min(1, dt * (dMe < 3 ? 4 : 0.6));
          if (dMe < 3 && a.mode === 0) (a.mode = 1), Chip.play("puff", { at: a, ref: 2, range: 20, id: "sea" });
          else if (dMe > 4) a.mode = 0;
          break;
        case "squid":
        case "octopus":
          if (dMe < (sp.id === "squid" ? 5 : 3) && a.modeT <= 0) {
            a.modeT = 2.5;
            a.gx = a.x - (dmx / (dMe || 1)) * 12;
            a.gz = a.z - (dmz / (dMe || 1)) * 12;
            a.gy = sp.bed ? deep.bedAt(a.gx, a.gz) : clamp(a.y - dmy * 0.5, W - a.bot, W - a.top);
            ocean.bubbles(a.x, a.y, a.z, reduced ? 3 : 8, 0.4);
            if (dMe < 12) Chip.play("squidJet", { at: a, ref: 3, range: 30, id: "sea" });
          }
          if (a.modeT > 0) want = sp.speed * 4;
          break;
        case "greatwhite":
        case "hammerhead":
          // circles past for a look, then on its way
          if (!a.leader && dMe < 30 && a.mode === 0 && a.modeT <= 0) (a.mode = 1), (a.modeT = 16);
          if (a.mode === 1) {
            if (a.modeT <= 0) (a.mode = 0), (a.modeT = 40), pickGoal(a);
            else {
              const ang = Math.atan2(a.x - me.x, a.z - me.z) + 0.6;
              a.gx = me.x + Math.sin(ang) * 10;
              a.gz = me.z + Math.cos(ang) * 10;
              a.gy = clamp(me.y - 1, Math.max(W - a.bot, deep.bedAt(a.gx, a.gz) + 2), W - a.top);
            }
          }
          break;
      }
      // the big ones never swim through you
      if (sp.len > 1.5 && dMe < sp.len * 0.55 + 1.2) {
        a.gy = a.y + (dmy > 0 ? -3 : 3);
        a.gx = a.x - dmx;
        a.gz = a.z - dmz;
      }
    }
    // the humpback comes up to blow now and then
    if (sp.id === "humpback" && !a.leader) {
      a.blowT -= dt;
      if (a.blowT < 12) a.gy = W - 0.6;
      if (a.blowT <= 0 && ocean.surfaceAt(a.x, a.z) - a.y < 1.6) {
        a.blowT = 55 + rnd() * 40;
        const bx = a.x + Math.sin(a.yaw) * 4.2, bz = a.z + Math.cos(a.yaw) * 4.2;
        if ((bx - me.x) ** 2 + (bz - me.z) ** 2 < 200 * 200) ocean.splash(bx, bz, 0.9, reduced);
        Chip.play("whale", { at: { x: bx, y: a.y + 1, z: bz }, ref: 16, rolloff: 0.7, range: 120, id: "whale" }); // (from its blowhole: 3D sound)
        pickGoal(a);
      }
    }
    // a dolphin keeps clear of jet skis: off the rider's line and down under it, quick about it, and no leaps near one
    const dodge = sp.id === "dolphin" && riders.length ? skiDodge(a, riders, DODGE_W) : null;
    if (dodge) {
      a.gx = dodge.x;
      a.gz = dodge.z;
      a.gy = Math.max(deep.bedAt(a.x, a.z) + 1, Math.min(a.gy, W - DOLPHIN.under));
      a.t = Math.max(a.t, 1.5);
      want = Math.max(want, sp.speed * 2.2);
      turn = 1.8;
    }
    // a dolphin near the surface leaps now and then
    if (a.mode === 2) {
      a.vy -= 9.8 * dt;
      a.y += a.vy * dt;
      a.x += Math.sin(a.yaw) * a.v * dt;
      a.z += Math.cos(a.yaw) * a.v * dt;
      a.pitch = Math.atan2(a.vy, a.v);
      const s = ocean.surfaceAt(a.x, a.z);
      if (a.vy < 0 && a.y < s - 0.4) {
        a.mode = 0;
        a.vy = 0;
        if ((a.x - me.x) ** 2 + (a.z - me.z) ** 2 < 120 * 120) ocean.splash(a.x, a.z, 0.4, reduced);
      }
      return;
    }
    if (sp.id === "dolphin" && !dodge && !reduced && a.y > W - 1.5 && a.modeT <= 0 && rnd() < dt * 0.15) {
      a.mode = 2;
      a.modeT = 6;
      a.vy = 4.6 + rnd() * 1.5;
      a.v = Math.max(a.v, 5);
      if ((a.x - me.x) ** 2 + (a.z - me.z) ** 2 < 120 * 120) ocean.splash(a.x, a.z, 0.35, reduced);
      return;
    }

    // --- steer for the goal, turn, pitch, bank -----------------------------------------------------------------------------
    const dx = a.gx - a.x, dz = a.gz - a.z, dh = Math.hypot(dx, dz);
    if (sp.bed) {
      // on the floor: a walk, a pause; a crab goes sideways
      // (it stops now and then, and once it's there)
      if (dh < 0.3 || Math.sin(uTime.value * 0.35 + a.i * 1.7) > 0.45) want = 0;
      const head = Math.atan2(dx, dz);
      const face = sp.id === "crab" ? head - Math.PI / 2 : head;
      const d = wrapA(face - a.yaw);
      a.yaw += clamp(d, -turn * dt, turn * dt);
      const go = Math.abs(d) < 0.8 ? want : want * 0.2;
      a.v += (go - a.v) * Math.min(1, dt * 2);
      a.x += Math.sin(head) * a.v * dt * Math.min(1, dh);
      a.z += Math.cos(head) * a.v * dt * Math.min(1, dh);
      const fx = Math.sin(a.yaw) * 0.3, fz = Math.cos(a.yaw) * 0.3;
      const lift = sp.id === "stingray" ? 0.35 + 0.2 * Math.sin(uTime.value * 0.4 + a.i) : sp.id === "octopus" ? 0.02 : 0.01;
      a.y = deep.bedAt(a.x, a.z) + lift;
      a.pitch = sp.id === "stingray" ? 0 : Math.atan2(deep.bedAt(a.x + fx, a.z + fz) - deep.bedAt(a.x - fx, a.z - fz), 0.6); // along the slope
      a.beat = a.v > 0.05 ? 1 : 0.2;
      return;
    }
    const d = wrapA(Math.atan2(dx, dz) - a.yaw), tr = clamp(d, -turn * dt, turn * dt);
    a.yaw += tr;
    a.roll += (-tr / Math.max(dt, 1e-3) * 0.25 - a.roll) * Math.min(1, dt * 2);
    const pWant = clamp(Math.atan2(a.gy - a.y, dodge ? 2 : Math.max(dh, 2)), -0.5, 0.5);
    a.pitch += (pWant - a.pitch) * Math.min(1, dt * (dodge ? 4 : 1.5));
    a.v += (want - a.v) * Math.min(1, dt * 0.8);
    const cp = Math.cos(a.pitch);
    let nx = a.x + Math.sin(a.yaw) * cp * a.v * dt, nz = a.z + Math.cos(a.yaw) * cp * a.v * dt, ny = a.y + Math.sin(a.pitch) * a.v * dt;
    if (sp.id === "jelly") ny = a.y + (a.gy - a.y) * Math.min(1, dt * 0.08) + Math.sin(uTime.value * 1.8 + a.i * 2.4) * 0.12 * dt;
    // the islands' rock (and the reef stacks): turn back for home
    if (ocean.rockAt(nx, ny, nz, Math.min(1.5, sp.len * 0.3))) {
      (nx = a.x), (nz = a.z);
      a.gx = a.hx;
      a.gz = a.hz;
      a.t = 6;
    }
    const surf = ocean.surfaceAt(nx, nz), bed = deep.bedAt(nx, nz);
    ny = clamp(ny, bed + Math.max(0.4, sp.len * 0.25), surf - Math.max(0.3, sp.len * 0.08));
    a.x = nx;
    a.y = ny;
    a.z = nz;
    a.beat = 0.6 + 0.4 * (a.v / Math.max(0.2, sp.speed));
  }

  function place(mesh, k, x, y, z, yaw, pitch, roll, s) {
    e.set(-pitch, yaw, roll);
    mesh.setMatrixAt(k, mtx.compose(vp.set(x, y, z), q.setFromEuler(e), vs.setScalar(s)));
  }

  // --- the helper pod each frame ---------------------------------------------------------------------------------------------
  function stepPod(dt, help, me, heading, events, reduced, atSurface, riders) {
    for (const ev of events) {
      if (ev.type === "come") {
        podState = "coming";
        podT = 0;
        // from 40 m off to one side of where you're heading
        const a = heading + (rnd() < 0.5 ? -1 : 1) * 0.9;
        podFrom = { x: me.x + Math.sin(a) * 40, z: me.z + Math.cos(a) * 40 };
        pod.forEach((d, i) => {
          d.x = podFrom.x + (i - 1) * 2.5;
          d.z = podFrom.z + (i % 2) * 2;
          d.y = Math.min(me.y, W - 1.2) - i * 0.4;
          d.yaw = Math.atan2(me.x - d.x, me.z - d.z);
        });
        Chip.play("dolphin", { at: pod[0], ref: 10, range: 80, id: "pod" });
      } else if (ev.type === "ask" || ev.type === "help") (podState = ev.type === "ask" ? "asking" : "helping"), Chip.play("dolphin", { at: pod[0], ref: 10, range: 80, id: "pod" });
      else if (ev.type === "bye") (podState = "leaving"), (podT = 0);
      else if (ev.type === "gone") podState = "away";
    }
    if (podState === "away") {
      podMesh.count = 0;
      return;
    }
    podT += dt;
    const ch = Math.cos(heading), shh = Math.sin(heading);
    pod.forEach((d, i) => {
      let tx, ty, tz, speed;
      // a jet ski near (yours, once you climb on one: they're leaving then; or another rider's): off its line, and under
      const dodge = riders.length ? skiDodge(d, riders, DODGE[i]) : null;
      if (podState === "leaving") {
        // off and away from you, picking up speed
        const a = dodge ? Math.atan2(dodge.x - d.x, dodge.z - d.z) : Math.atan2(d.x - me.x, d.z - me.z) + (i - 1) * 0.2;
        d.yaw += wrapA(a - d.yaw) * Math.min(1, dt * (dodge ? 6 : 2));
        speed = 4 + podT * 3 + (dodge ? 4 : 0);
        d.vx = Math.sin(d.yaw) * speed;
        d.vz = Math.cos(d.yaw) * speed;
        d.x += d.vx * dt;
        d.z += d.vz * dt;
        const down = dodge ? Math.min(d.y - 1, ocean.surfaceAt(d.x, d.z) - DOLPHIN.under) : d.y - 1;
        d.y += (Math.max(down, deep.bedAt(d.x, d.z) + 1.5) - d.y) * Math.min(1, dt * (dodge ? 4 : 0.5));
        d.beat = 2.2;
      } else {
        const sl = podState === "asking" ? ASK[i] : SLOTS[i];
        const circ = podState === "asking" ? Math.sin(podT * 0.9 + d.ph) * 0.8 : 0;
        // your frame: x to your right, z ahead
        tx = me.x + ch * (sl[0] + circ) + shh * sl[2];
        tz = me.z - shh * (sl[0] + circ) + ch * sl[2];
        ty = me.y + sl[1] + Math.sin(podT * 1.3 + d.ph) * 0.25;
        const s = ocean.surfaceAt(tx, tz), bed = deep.bedAt(tx, tz);
        ty = clamp(ty, bed + 0.8, s - 0.45);
        // with a swimmer at the surface they porpoise: arcing up out of the water and back in, now one, now another
        if (podState === "helping" && atSurface && !reduced && !dodge) ty = s - 0.4 + Math.max(-0.4, (Math.sin(podT * 1.9 + d.ph * 2.3) - 0.5) * 2.6);
        // (another rider's jet ski near: aside off its line and down, then back to you once it's by)
        if (dodge) (tx = dodge.x), (tz = dodge.z), (ty = Math.max(deep.bedAt(tx, tz) + 0.8, Math.min(ty, ocean.surfaceAt(tx, tz) - DOLPHIN.under)));
        const dx = tx - d.x, dy = ty - d.y, dz = tz - d.z, dist = Math.hypot(dx, dy, dz);
        // swim in (they get here in DOLPHIN.arrive s), then keep station: a spring that's stiff enough at 3× speed
        const k = podState === "coming" ? Math.max(6, dist / Math.max(0.4, DOLPHIN.arrive - podT)) : 0;
        if (podState === "coming") {
          const u = Math.min(1, (k * dt) / (dist || 1));
          d.vx = (dx / (dist || 1)) * k;
          d.vz = (dz / (dist || 1)) * k;
          d.x += dx * u;
          d.y += dy * u;
          d.z += dz * u;
        } else {
          // (dodging, never faster than a dolphin can swim: 12 m/s)
          const st = Math.min(1 - Math.exp(-dt * 5), dodge ? (12 * dt) / (dist || 1) : 1);
          d.vx = (dx * st) / Math.max(dt, 1e-3);
          d.vz = (dz * st) / Math.max(dt, 1e-3);
          d.x += dx * st;
          d.y += dy * st;
          d.z += dz * st;
        }
        const hs = Math.hypot(d.vx, d.vz);
        const face = podState === "asking" ? Math.atan2(me.x - d.x, me.z - d.z) : hs > 0.8 ? Math.atan2(d.vx, d.vz) : heading;
        d.yaw += wrapA(face - d.yaw) * Math.min(1, dt * 4);
        d.beat = podState === "asking" ? 0.8 : clamp(hs / 3, 0.6, 3);
      }
      // in or out of the water: a splash
      const above = d.y > ocean.surfaceAt(d.x, d.z);
      if (above !== Boolean(d.above) && podState !== "away") ocean.splash(d.x, d.z, 0.3, reduced);
      d.above = above;
      const vy = (d.y - (d.py ?? d.y)) / Math.max(dt, 1e-3);
      d.pitch += (clamp(Math.atan2(vy, Math.max(1, Math.hypot(d.vx, d.vz))), -0.5, 0.5) - d.pitch) * Math.min(1, dt * 3);
      d.py = d.y;
      d.roll = podState === "asking" && !reduced ? Math.sin(podT * 1.7 + d.ph) * 0.5 : Math.sin(podT * 0.7 + d.ph) * 0.12;
      place(podMesh, i, d.x, d.y, d.z, d.yaw, d.pitch, d.roll, 1);
      podBeat.array[i] = d.beat;
    });
    podMesh.count = podState === "leaving" && podT > DOLPHIN.leave ? 0 : 3;
    podMesh.instanceMatrix.needsUpdate = true;
    podBeat.needsUpdate = true;
    // a click and a whistle now and then while they're with you
    if (podState === "helping" && rnd() < dt * 0.12) Chip.play("dolphin", { at: pod[(rnd() * pod.length) | 0], ref: 10, range: 80, id: "pod" });
  }

  const cam = new THREE.Vector3();
  const stats = { shown: 0 };
  return {
    group,
    get podState() {
      return podState;
    },
    /** The helper pod's dolphins (tests and the console). */
    pod,
    kinds,
    /** o: { reduced, under (the camera), help (sea/dolphins.js), events, me (your body's centre), heading, swimming, riders (jetRiders(); from bumps if left out) }. */
    update(dt, t, o) {
      uTime.value = t;
      cam.copy(camera.position);
      const me = o.me, meUnder = o.swimming && o.depth > 1;
      const riders = o.riders ?? (bumps ? jetRiders(bumps.all(), RIDERS) : NONE);
      let shown = 0;
      for (const K of kinds) {
        const { sp, mesh, all } = K;
        let n = 0;
        for (const a of all) {
          const d2 = (a.x - cam.x) ** 2 + (a.y - cam.y) ** 2 + (a.z - cam.z) ** 2;
          if (d2 > K.far2) continue;
          if (!o.under && W - a.y > 14 && sp.id !== "humpback") continue; // from over the water, only what's near the top shows
          step(a, Math.min(dt, 0.05), me, meUnder, o.reduced, riders);
          place(mesh, n, a.x, a.y, a.z, a.yaw, a.pitch, sp.bed ? 0 : a.roll, a.s * (1 + a.puff * 0.7));
          K.beat.array[n] = a.beat;
          n++;
        }
        mesh.count = n;
        mesh.visible = n > 0; // (none shown: no draw at all)
        if (K.glow) (K.glow.count = n), (K.glow.visible = n > 0);
        if (n) {
          mesh.instanceMatrix.needsUpdate = true;
          K.beat.needsUpdate = true;
        }
        K.shown = n;
        shown += n;
      }
      anMesh.visible = o.under;
      stepPod(Math.min(dt, 0.05), o.help, me, o.heading, o.events, o.reduced, o.swimming && o.depth < 1.2, riders);
      stats.shown = shown;
    },
    stats: () => ({ shown: stats.shown, species: kinds.length, animals: kinds.reduce((s, k) => s + k.all.length, 0), pod: podState, by: Object.fromEntries(kinds.map((k) => [k.sp.id, k.shown])) }),
    /** Where each species lives, for tests and the console: { id: [{ x, y, z }] }. */
    where: () => Object.fromEntries(kinds.map((k) => [k.sp.id, k.all.map((a) => ({ x: Math.round(a.x), y: Math.round(a.y * 10) / 10, z: Math.round(a.z) }))])),
  };
}
