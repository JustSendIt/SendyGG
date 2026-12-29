// The islands' plants (UNIVERSE.md §4 "Plants and the wind"): the flowers, and the part that runs the
// grass (grass.js), the wind (wind.js) and the push field together. props.js hands each region over as
// it scatters it (createFlora → region() per island, finish()), then calls update(t) every frame and
// cull() four times a second.
//
// Flowers: five species, built here from petals, centres and leaves (no factory model):
//   daisy      13 + 13 rays in two rings round a domed gold disc of seeds
//   tulip      a cup of six broad petals (three in, three out), stamens inside, two strap leaves
//   lily       six pointed, recurved petals, six long stamens with anthers that glow at night
//   poppy      five broad notched petals with a dark blotch, a ring of gold stamens round the seed cap
//   pom        a ball of tiny star florets on a tall stem (an allium), strap leaves at its foot
// Each grows in drifts of one species and one colour (with a little hue, size and lean of its own),
// round the spots props.js used to plant its old flowers, plus singles; sparse lilies and poppies on
// the Frontier. Three levels of detail (near ~250–450 triangles, mid ~40–60, far 14), each an
// instanced mesh per species (the far one shared), refilled only when what's in view changes. Their
// stems bend on an arc by the breeze and the gusts (a little less than the grass) and by the push field,
// and the head turns with the stem's tip. The anthers and seed discs glow faintly by day and brightly
// by night (the day/night sky's `night`, when it's up; the old fixed night counts as night).
import { SEE, seeing, lightChip } from "../vr/see.js";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { reducedMotion } from "../engine/loop.js";
import { bus } from "./bus.js";
import { createMeadow, createPushField, PLANT_GLSL } from "./grass.js";
import { hash01, rng } from "./layout.js";
import { roadNear } from "./road-surface.js";
import { biomeOf } from "./biomes.js";
import { PAL, withRim } from "./mats.js";
import { createWind } from "./wind.js";
import { VIEW } from "./view.js";
import { ARENA, footDist, toLocal } from "./sports/arenas.js";
import { smooth } from "../helpers.js";
import { breath, curtain } from "../engine/breath.js";

// --- shapes ----------------------------------------------------------------------------------------------------------
const C = (hex) => new THREE.Color(hex);
const WHITE = C("#ffffff");

/** Gives geo the flowers' attributes: color (from col(p) → Color) and aPart (petal mask, glow, bend height). */
function dress(geo, col, mask = 0, glow = 0, bend = null) {
  const g = geo.index ? geo : mergeVertices(geo);
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const n = g.attributes.position.count, p = new THREE.Vector3();
  const c = new Float32Array(n * 3), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(g.attributes.position, i);
    const cc = typeof col === "function" ? col(p) : col;
    c[i * 3] = cc.r;
    c[i * 3 + 1] = cc.g;
    c[i * 3 + 2] = cc.b;
    a[i * 3] = typeof mask === "function" ? mask(p) : mask;
    a[i * 3 + 1] = typeof glow === "function" ? glow(p) : glow;
    a[i * 3 + 2] = bend == null ? p.y : bend;
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  g.setAttribute("aPart", new THREE.BufferAttribute(a, 3));
  return g;
}

/** A surface over u (0..1 along) × v (-1..1 across): at(u, v) → [x, y, z], paint(u, v) → [Color, mask, glow]. */
function surface(nu, nv, at, paint, bend) {
  const pos = [], col = [], prt = [], idx = [];
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = (j / nv) * 2 - 1;
      const p = at(u, v);
      pos.push(p[0], p[1], p[2]);
      const [c, m, g] = paint(u, v);
      col.push(c.r, c.g, c.b);
      prt.push(m, g, bend);
    }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = a + 1, c = a + nv + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(prt, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const WIDTH = {
  ray: (u) => (0.45 + 0.55 * smooth(0, 0.25, u)) * (u > 0.78 ? 0.45 + 0.55 * Math.sqrt(Math.max(0, 1 - ((u - 0.78) / 0.22) ** 2)) : 1),
  cup: (u) => Math.pow(Math.sin(Math.PI * (0.1 + 0.85 * Math.pow(u, 0.8))), 0.6),
  fan: (u) => Math.pow(Math.sin(Math.PI * (0.04 + 0.66 * Math.pow(u, 0.7))), 0.5),
  star: (u) => Math.sin(Math.PI * u) * (1 - 0.3 * u),
  leaf: (u) => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.9),
  strap: (u) => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.45)), 0.7),
};

/**
 * A petal (or a leaf) leaving `base` at angle `ang` round y: it rises at `rise` (rad above level) and bends down by
 * `droop` (rad over its length), `cup` lifts its sides, `notch` dents its tip, `fold` creases its midrib.
 */
function blade(o, nu, nv, paint, bend) {
  const { ang, len, wid, rise, droop = 0, cup = 0, fold = 0, notch = 0, shape = "leaf", base = [0, 0, 0] } = o;
  const ox = Math.cos(ang), oz = Math.sin(ang), sx = -oz, sz = ox;
  const W = WIDTH[shape];
  const P = (uu) => {
    let x = base[0], y = base[1], z = base[2];
    const n = 14;
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) / n) * uu, ph = rise - droop * t, st = (len * uu) / n;
      x += ox * Math.cos(ph) * st;
      z += oz * Math.cos(ph) * st;
      y += Math.sin(ph) * st;
    }
    return [x, y, z];
  };
  return surface(
    nu,
    nv,
    (u, v) => {
      const uu = u * (1 - notch * (1 - v * v) * u ** 3);
      const p = P(uu), ph = rise - droop * uu;
      const nx = -ox * Math.sin(ph), ny = Math.cos(ph), nz = -oz * Math.sin(ph); // the surface's own up
      const w = wid * W(u) * 0.5;
      const lift = cup * v * v * w + fold * Math.abs(v) * w;
      return [p[0] + sx * v * w + nx * lift, p[1] + ny * lift, p[2] + sz * v * w + nz * lift];
    },
    paint,
    bend,
  );
}

/** A petal's colours: its throat at the base, the instance's colour through it, a paler edge and tip. */
const petalPaint = (throat, deep = 0.18, reach = 0.35) => (u, v) => {
  const c = throat.clone().lerp(WHITE, smooth(reach * 0.7, reach * 2, u));
  const m = (deep + (1 - deep) * smooth(0, reach, u)) * (1 - 0.16 * smooth(0.72, 1, u)) * (1 - 0.1 * v * v);
  return [c, m, 0];
};
/** Tips a flower's head (the parts hung at the stem's top, H) by `tilt` rad round x: it looks out, not just up. */
const tipHead = (parts, H, tilt) => {
  for (const g of parts) g.translate(0, -H, 0).rotateX(tilt).translate(0, H, 0);
  return parts;
};
const greenPaint = (dark, light) => {
  const a = C(dark), b = C(light), c = new THREE.Color();
  return (u, v) => [c.copy(a).lerp(b, Math.min(1, u * 0.75 + (1 - Math.abs(v)) * 0.25)).clone(), 0, 0];
};
const leafPaint = greenPaint("#2a7a34", "#7ad85a");

/** The stem: a thin tube up to H with a gentle S, coloured dark to light. */
function stem(H, r, radial, segs, wob = 0.012) {
  const g = new THREE.CylinderGeometry(r * 0.75, r, H, radial, segs, true).translate(0, H / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) + wob * Math.sin((Math.PI * y) / H));
  }
  g.computeVertexNormals();
  const a = C("#2c7a36"), b = C("#64c84c"), c = new THREE.Color();
  return dress(g, (q) => c.copy(a).lerp(b, q.y / H), 0, 0, null);
}
/** A dome (a disc's top) of radius r and height h at y; col(p) colours it. */
function dome(r, h, y, ws, hs, col, mask = 0, glow = 0, bend = y) {
  const g = new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, h / r, 1).translate(0, y, 0);
  g.computeVertexNormals();
  return dress(g, col, mask, glow, bend);
}
/** A small polyhedron (seed, anther, floret) at p. */
function bead(kind, r, p, col, mask = 0, glow = 0, bend = p[1], stretch = [1, 1, 1]) {
  const g = kind === "tetra" ? new THREE.TetrahedronGeometry(r, 0) : kind === "octa" ? new THREE.OctahedronGeometry(r, 0) : new THREE.SphereGeometry(r, 6, 4);
  g.scale(...stretch).translate(p[0], p[1], p[2]);
  return dress(g, col, mask, glow, bend);
}
/** A thin filament from a to b (a stamen), with radial sides. */
function filament(a, b, r, col, glow = 0, bend = a[1]) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = d.length();
  const g = new THREE.CylinderGeometry(r * 0.7, r, L, 3, 1, true).translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(a[0], a[1], a[2]);
  return dress(g, col, 0, glow, bend);
}
const ringOf = (n, phase = 0) => Array.from({ length: n }, (_, i) => phase + (i / n) * Math.PI * 2);

// --- the species: build(detail) → geometry (2 near, 1 mid); colours the instance tints from --------------------------------
export const SPECIES = {
  daisy: {
    palettes: ["#fff6fb", "#ff9fd8", "#c4adff", "#8fe8ff", "#ffe3f3"],
    scale: [1.15, 1.6],
    stiff: 1,
    build(d) {
      const H = 0.42, head = [];
      const rays = d > 1 ? 13 : 9, throat = C("#ffe58a");
      for (const a of ringOf(rays)) head.push(blade({ ang: a, len: 0.125, wid: 0.034, rise: 0.22, droop: 0.4, cup: 0.35, shape: "ray", base: [Math.cos(a) * 0.026, H + 0.012, Math.sin(a) * 0.026] }, d > 1 ? 4 : 1, d > 1 ? 2 : 1, petalPaint(throat, 0.55, 0.3), H));
      if (d > 1) for (const a of ringOf(rays, Math.PI / rays)) head.push(blade({ ang: a, len: 0.105, wid: 0.03, rise: 0.4, droop: 0.45, cup: 0.3, shape: "ray", base: [Math.cos(a) * 0.022, H + 0.016, Math.sin(a) * 0.022] }, 3, 1, petalPaint(throat, 0.55, 0.3), H));
      const gold = C("#ffc21a"), deep = C("#e07a10");
      head.push(dome(0.036, 0.024, H + 0.008, d > 1 ? 12 : 6, d > 1 ? 4 : 2, (p) => gold.clone().lerp(deep, 1 - Math.min(1, Math.hypot(p.x, p.z) / 0.036)), 0, 0.22, H));
      if (d > 1) {
        // the disc's seeds, in a sunflower spiral
        for (let i = 0; i < 16; i++) {
          const rr = 0.031 * Math.sqrt((i + 0.5) / 16), a = i * 2.39996;
          const y = H + 0.008 + 0.024 * Math.sqrt(Math.max(0, 1 - (rr / 0.036) ** 2));
          head.push(bead("tetra", 0.0055, [Math.cos(a) * rr, y + 0.002, Math.sin(a) * rr], C("#b85010"), 0, 0.45, H));
        }
      }
      const parts = [stem(H, 0.009, d ? 5 : 3, d > 1 ? 4 : 1), ...tipHead(head, H, 0.42)];
      if (d > 1) for (const [h, a] of [[0.13, 0.4], [0.24, 3.4]]) parts.push(blade({ ang: a, len: 0.11, wid: 0.036, rise: 0.7, droop: 1.3, fold: 0.5, shape: "leaf", base: [Math.cos(a) * 0.008, h, Math.sin(a) * 0.008] }, 4, 2, leafPaint, h));
      else parts.push(blade({ ang: 0.4, len: 0.1, wid: 0.034, rise: 0.6, droop: 1.2, shape: "leaf", base: [0, 0.16, 0] }, 1, 1, leafPaint, 0.16));
      return parts;
    },
  },
  tulip: {
    palettes: ["#ff2bd6", "#ff4f5e", "#ffb340", "#9b5cff", "#ff7bd5", "#fff1c9"],
    scale: [1.15, 1.55],
    stiff: 0.8,
    build(d) {
      const H = 0.36, head = [];
      const throat = C("#ffe066"), nu = d > 1 ? 5 : 2, nv = d > 1 ? 2 : 1;
      for (const a of ringOf(3)) head.push(blade({ ang: a, len: 0.12, wid: 0.072, rise: 1.18, droop: -0.5, cup: 0.85, shape: "cup", base: [Math.cos(a) * 0.012, H - 0.004, Math.sin(a) * 0.012] }, nu, nv, petalPaint(throat, 0.3), H));
      for (const a of ringOf(3, Math.PI / 3)) head.push(blade({ ang: a, len: 0.112, wid: 0.068, rise: 1.3, droop: -0.42, cup: 0.9, shape: "cup", base: [Math.cos(a) * 0.006, H - 0.002, Math.sin(a) * 0.006] }, nu, nv, petalPaint(throat, 0.3), H));
      if (d > 1) {
        for (const a of ringOf(6, 0.3)) {
          const top = [Math.cos(a) * 0.014, H + 0.045, Math.sin(a) * 0.014];
          head.push(filament([0, H, 0], top, 0.0025, C("#f6f0c8"), 0, H));
          head.push(bead("octa", 0.006, top, C("#2a1440"), 0, 0.3, H, [1, 1.8, 1]));
        }
        head.push(bead("sphere", 0.009, [0, H + 0.05, 0], C("#e8f0a0"), 0, 0.2, H));
      }
      const parts = [stem(H, 0.012, d ? 6 : 3, d > 1 ? 4 : 1, 0.006), ...tipHead(head, H, 0.08)];
      // two strap leaves from the foot
      for (const a of d ? [0.3, 3.5] : [0.3]) parts.push(blade({ ang: a, len: 0.32, wid: 0.06, rise: 1.25, droop: 1.9, cup: 0.6, shape: "strap", base: [Math.cos(a) * 0.01, 0.01, Math.sin(a) * 0.01] }, d > 1 ? 6 : 2, d > 1 ? 2 : 1, greenPaint("#2a7036", "#86d860"), 0.05));
      return parts;
    },
  },
  lily: {
    palettes: ["#00e5ff", "#ff2bd6", "#c6f000", "#ffffff", "#ff8a3d", "#b18cff"],
    scale: [1.1, 1.5],
    stiff: 1.05,
    build(d) {
      const H = 0.48, head = [];
      const throat = C("#fffdf0"), nu = d > 1 ? 5 : 2, nv = d > 1 ? 2 : 1;
      for (const a of ringOf(6)) head.push(blade({ ang: a, len: 0.13, wid: 0.042, rise: 0.85, droop: 1.35, cup: 0.15, fold: 0.25, shape: "star", base: [Math.cos(a) * 0.008, H, Math.sin(a) * 0.008] }, nu, nv, petalPaint(throat, 0.15, 0.3), H));
      const anther = C("#ffe94a");
      if (d > 1) {
        for (const a of ringOf(6, 0.5)) {
          const top = [Math.cos(a) * 0.045, H + 0.085, Math.sin(a) * 0.045];
          head.push(filament([0, H, 0], top, 0.0024, C("#e8fff0"), 0.25, H));
          head.push(bead("octa", 0.008, top, anther, 0, 1, H, [1.6, 0.7, 1.6]));
        }
        head.push(filament([0, H, 0], [0.006, H + 0.1, 0], 0.003, C("#9fffe0"), 0.5, H));
      } else head.push(bead("octa", 0.022, [0, H + 0.06, 0], anther, 0, 1, H, [1, 0.6, 1])); // mid: the anthers as one glowing knot
      const parts = [stem(H, 0.008, d ? 5 : 3, d > 1 ? 4 : 1), ...tipHead(head, H, 0.5)];
      if (d > 1) for (const [h, a] of [[0.12, 0.8], [0.22, 2.9], [0.31, 5.0]]) parts.push(blade({ ang: a, len: 0.12, wid: 0.022, rise: 0.9, droop: 1.4, fold: 0.4, shape: "leaf", base: [Math.cos(a) * 0.006, h, Math.sin(a) * 0.006] }, 4, 2, leafPaint, h));
      else parts.push(blade({ ang: 0.8, len: 0.12, wid: 0.024, rise: 0.8, droop: 1.3, shape: "leaf", base: [0, 0.18, 0] }, 1, 1, leafPaint, 0.18));
      return parts;
    },
  },
  poppy: {
    palettes: ["#ff4d3a", "#ff8a3d", "#ffcf3a", "#ff6fb0", "#ff2f6e"],
    scale: [1.15, 1.6],
    stiff: 1.1,
    build(d) {
      const H = 0.4, head = [];
      const throat = C("#141a12"), nu = d > 1 ? 4 : 1, nv = d > 1 ? 2 : 1;
      for (const a of ringOf(d > 1 ? 5 : 4, 0.2)) head.push(blade({ ang: a, len: 0.085, wid: 0.09, rise: 0.8, droop: 0.55, cup: 0.75, notch: 0.14, shape: "fan", base: [Math.cos(a) * 0.01, H, Math.sin(a) * 0.01] }, nu, nv, petalPaint(throat, 0.0, 0.2), H));
      head.push(dome(0.016, 0.014, H + 0.006, d > 1 ? 8 : 4, 2, C("#5a7a3a"), 0, 0, H));
      if (d > 1) {
        // the seed cap's star, and a ring of gold stamens
        for (const a of ringOf(6)) head.push(bead("tetra", 0.004, [Math.cos(a) * 0.009, H + 0.021, Math.sin(a) * 0.009], C("#2a1440"), 0, 0, H));
        for (const a of ringOf(12, 0.1)) head.push(bead("octa", 0.0045, [Math.cos(a) * 0.024, H + 0.016, Math.sin(a) * 0.024], C("#ffd23a"), 0, 0.6, H));
      }
      const parts = [stem(H, 0.0085, d ? 5 : 3, d > 1 ? 4 : 1, 0.02), ...tipHead(head, H, 0.36)];
      if (d > 1) for (const [h, a] of [[0.08, 1.2], [0.17, 4.1]]) parts.push(blade({ ang: a, len: 0.1, wid: 0.04, rise: 0.8, droop: 1.6, fold: 0.6, shape: "leaf", base: [Math.cos(a) * 0.008, h, Math.sin(a) * 0.008] }, 4, 2, leafPaint, h));
      return parts;
    },
  },
  pom: {
    palettes: ["#b77cff", "#ff5ad8", "#7fdcff", "#e8e0ff", "#ff9a5a"],
    scale: [1.05, 1.45],
    stiff: 1.25,
    build(d) {
      const H = 0.62, R = 0.058, cy = H + R * 0.85, parts = [stem(H, 0.008, d ? 5 : 3, d > 1 ? 5 : 1, 0.016)];
      const ball = new THREE.IcosahedronGeometry(R, d > 1 ? 1 : 0);
      const pp = ball.attributes.position;
      for (let i = 0; i < pp.count; i++) {
        const k = 1 + (hash01(`${pp.getX(i).toFixed(4)},${pp.getY(i).toFixed(4)},${pp.getZ(i).toFixed(4)}`) - 0.5) * 0.16;
        pp.setXYZ(i, pp.getX(i) * k, pp.getY(i) * k * 0.94, pp.getZ(i) * k);
      }
      ball.translate(0, cy, 0);
      ball.computeVertexNormals();
      parts.push(dress(ball, C("#f4eaff"), (p) => 0.75 + 0.25 * Math.min(1, Math.max(0, (p.y - H) / (2 * R))), 0.08, H));
      if (d > 1) {
        // the florets: little six-pointed stars all over the ball, paler at their tips
        const centre = new THREE.Vector3(0, cy, 0);
        for (let i = 0; i < 30; i++) {
          const y = 1 - (2 * (i + 0.5)) / 30, rr = Math.sqrt(1 - y * y), a = i * 2.39996;
          const n = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr);
          const g = new THREE.ConeGeometry(0.016, 0.009, 6, 1).translate(0, 0.0045, 0);
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
          g.translate(n.x * R * 0.97, cy + n.y * R * 0.97 * 0.94, n.z * R * 0.97);
          parts.push(dress(g, WHITE, (p) => (p.distanceTo(centre) > R * 1.06 ? 0.55 : 0.85), (p) => (p.distanceTo(centre) > R * 1.06 ? 0.4 : 0), H));
        }
      }
      for (const a of d > 1 ? [0.5, 2.6, 4.4] : [0.5]) parts.push(blade({ ang: a, len: 0.24, wid: 0.03, rise: 1.0, droop: 2.0, cup: 0.7, shape: "strap", base: [Math.cos(a) * 0.01, 0.01, Math.sin(a) * 0.01] }, d > 1 ? 5 : 1, 1, greenPaint("#2a7036", "#8ad860"), 0.04));
      return parts;
    },
  },
};
export const SPECIES_IDS = Object.keys(SPECIES);

/** The far flower, the same for every species: a stem and a tinted bloom. */
function farFlower() {
  const H = 0.45;
  const s = stem(H, 0.012, 3, 1, 0);
  const b = new THREE.OctahedronGeometry(0.062, 0).scale(1, 0.62, 1).translate(0, H + 0.02, 0);
  return [s, dress(b, WHITE, (p) => (p.y > H + 0.02 ? 0.9 : 0.75), 0.15, H)];
}

/** The flowers' material: the toy finish, bent in the vertex shader, petal colour per instance, glow per vertex. */
function flowerMaterial(shared) {
  const m = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }), PAL.pink, 0.22, 2.6);
  m.name = "PlantFlower";
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    base(shader, r);
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 aInst;\nattribute vec4 aLean;\nattribute vec3 aTint;\nattribute vec3 aPart;\nvarying float vGlow;\nvarying float vPetal;\n${PLANT_GLSL}`)
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, aTint, aPart.x);")
      .replace(
        "#include <beginnormal_vertex>",
        `float fcy = cos(aInst.z), fsy = sin(aInst.z);
        vec2 froot = aInst.xy;
        // the stem's bend: its own lean, the wind (a little less than the grass) and the push field
        vec2 fb = aLean.xy + (windAt(froot) * 0.6 + pushAt(froot) * 0.95) * aLean.z;
        fb += vec2(-uBreeze.y, uBreeze.x) * min(uBreeze.w, 1.0) * 0.07 * sin(uWT * 7.0 + froot.x * 2.1 + froot.y * 1.3);
        float fm = length(fb);
        float fk = min(fm * 2.2, 3.6);
        vec2 fdir = fm > 1e-4 ? fb / fm : vec2(1.0, 0.0);
        float fh = aPart.z * aInst.w;
        float fa = min(fk * fh, 1.45);
        float frest = fk > 1e-3 ? max(fh - fa / fk, 0.0) : 0.0;
        float fox = fk > 1e-3 ? (1.0 - cos(fa)) / fk + frest * sin(fa) : 0.0;
        float foy = fk > 1e-3 ? sin(fa) / fk + frest * cos(fa) : fh;
        // what hangs at that height turns with the stem's tip (about the axis across the bend)
        vec3 fax = vec3(fdir.y, 0.0, -fdir.x);
        float fc = cos(fa), fs = sin(fa);
        vec3 frn = vec3(fcy * normal.x + fsy * normal.z, normal.y, -fsy * normal.x + fcy * normal.z);
        vec3 objectNormal = frn * fc + cross(fax, frn) * fs + fax * dot(fax, frn) * (1.0 - fc);`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 flp = position * aInst.w;
        vec3 frel = vec3(fcy * flp.x + fsy * flp.z, flp.y - fh, -fsy * flp.x + fcy * flp.z);
        vec3 transformed = vec3(froot.x + fdir.x * fox, foy, froot.y + fdir.y * fox) + frel * fc + cross(fax, frel) * fs + fax * dot(fax, frel) * (1.0 - fc);
        vGlow = aPart.y;
        vPetal = aPart.x;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGlow;\nuniform float uPetal;\nvarying float vGlow;\nvarying float vPetal;")
      // the anthers and discs glow; the petals keep a little light of their own (a toy's, brighter by night)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * (vGlow * uGlow + vPetal * uPetal);");
  };
  m.customProgramCacheKey = () => "sendPlantFlower1";
  return m;
}

// --- where the plants grow ---------------------------------------------------------------------------------------------
const MIX = {
  kingdom: { tulip: 3, daisy: 2, pom: 2, poppy: 2, lily: 1 },
  valley: { daisy: 3, poppy: 3, lily: 2, pom: 1, tulip: 1 },
  frontier: { lily: 3, poppy: 2 },
};
const pickW = (w, x) => {
  const tot = Object.values(w).reduce((a, b) => a + b, 0);
  let t = x * tot;
  for (const [k, v] of Object.entries(w)) if ((t -= v) < 0) return k;
  return Object.keys(w)[0];
};

/** How far a clump's root keeps from a Send tile (m): its blades lean out about this far, more in a gust. */
export const PLOT_GAP = 0.45;
/** The Send tiles of `places`, from plots(p) → { hw, hd }: [{ x, z, c, s, hw, hd, r }] (turned as the building is, the gap in). */
export function plotBoxes(places, plots) {
  const out = [];
  if (!plots) return out;
  for (const p of places) {
    const t = plots(p);
    if (!t) continue;
    const hw = t.hw + PLOT_GAP, hd = t.hd + PLOT_GAP;
    out.push({ x: p.x, z: p.z, c: Math.cos(p.ry), s: Math.sin(p.ry), hw, hd, r: Math.hypot(hw, hd) });
  }
  return out;
}
/** Is (x, z) on the tile? */
export const inPlot = (t, x, z) => {
  const dx = x - t.x, dz = z - t.z;
  return Math.abs(dx * t.c - dz * t.s) < t.hw && Math.abs(dx * t.s + dz * t.c) < t.hd;
};

/**
 * The plants. createFlora({ root, layout, avoid, colliders }) in buildProps; then per region region(r, { taken, spots })
 * (taken: props.js's spots, spots: its old flower spots); finish() once; update(t) every frame; cull(camera, far, near)
 * four times a second. The world's API (bus "ready") brings the renderer, you, the others and the sky's light.
 */
/**
 * `placed`: flowers and grass set down by hand (a World Kit world's patches: kit/install.js), { flowers: [{ sp, x, z,
 * tint? }], grass: [[x, z, r]], look }: planted with the rest when finish() builds.
 * `plots(p)`: the glowing Send tile round building p, { hw, hd } in metres (half its width and depth, in the building's
 * own frame): no blade grows on it or leans over it (the owner, 2026-12-13: "don't have grass over the building grids").
 */
export function createFlora({ root, layout, avoid, colliders = null, placed = null, plots = null }) {
  const regions = layout.regionIds.filter((r) => layout.islands[r]);
  const bounds = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const r of regions) {
    const g = layout.islands[r];
    bounds.x0 = Math.min(bounds.x0, g.x0);
    bounds.z0 = Math.min(bounds.z0, g.z0);
    bounds.x1 = Math.max(bounds.x1, g.x0 + g.w * g.res);
    bounds.z1 = Math.max(bounds.z1, g.z0 + g.h * g.res);
  }
  const wind = createWind(bounds);
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const shared = { ...wind.uniforms, uPush: { value: blank }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.2 }, uGlow: { value: 1.6 }, uPetal: { value: 0.15 } };
  const meadow = createMeadow();
  const group = new THREE.Group();
  group.name = "plants";
  group.matrixAutoUpdate = false;
  root.add(group);
  const fl = []; // flowers: [x, z, yaw, scale, leanX, leanZ, stiff, r, g, b, species, rank]

  /**
   * Where plants may grow in region r. Grass grows right up to what stands there: on the island (not its lip), off
   * the roads (2.3 m half-width, + a hand's breadth), off doorsteps, warp rings, arrivals and bridge landings, and
   * never through anything solid (colliders.ground() with roofs: tiles, walls, trunks, rocks, pillars). A 2 m mask
   * marks the cells clear all over (no checks per clump) and the edge cells (each clump checked).
   * Flowers keep to the old props' rule (avoid(), clear of places by fit + 3.5 m) and off trunks and rocks.
   */
  const roadGap = roadNear(Object.values(layout.roads).flat()); // (every district's: one's road runs on along the next one's edge)
  function grower(r, taken) {
    const g = layout.islands[r];
    const b = { x0: g.x0, z0: g.z0, x1: g.x0 + g.w * g.res, z1: g.z0 + g.h * g.res };
    const R = 2, w = Math.ceil((b.x1 - b.x0) / R), h = Math.ceil((b.z1 - b.z0) / R), half = R * 0.71;
    const keep = []; // [x, z, radius]: doorsteps, the warp ring and arrival, bridge landings, the Launchpad
    const mine = [...layout.places.values()].filter((p) => p.region === r);
    for (const p of mine) if (p.front) keep.push([p.front.x, p.front.z, 1.8]);
    const arr = layout.arrivals[r];
    if (arr) keep.push([arr.x, arr.z, 2.6]);
    if (arr?.ring) keep.push([arr.ring.x, arr.ring.z, 2.8]);
    for (const bd of layout.bridges) keep.push([bd.ax, bd.az, 4.5], [bd.bx, bd.bz, 4.5]);
    const lp = layout.launchpad;
    if (lp.region === r) keep.push([lp.x, lp.z, lp.r + 1.5]);
    const ROAD = 2.55;
    const keepGap = (x, z) => {
      let d = 1e9;
      for (const k of keep) d = Math.min(d, Math.hypot(k[0] - x, k[1] - z) - k[2]);
      return d;
    };
    const standing = (x, z) => colliders && colliders.ground(x, z, 1000, 0, true) > 0.05;
    // the Send tiles, every building's near this region (one by its edge reaches into the next): flush with the ground since
    // 2026-12-08, so nothing "stands" there and the rule above misses them
    const tiles = plotBoxes(layout.places.values(), plots).filter((t) => t.x > b.x0 - t.r && t.x < b.x1 + t.r && t.z > b.z0 - t.r && t.z < b.z1 + t.r);
    const onPlot = (x, z) => tiles.some((t) => inPlot(t, x, z));
    // the sports' stadiums (sports/arenas.js): no grass on a pitch, a court or through the stands; d: m outside its walls
    const arenas = (layout.arenas ?? []).filter((a) => ARENA[a.sport]);
    const arenaGap = (x, z) => {
      let d = 1e9;
      for (const a of arenas) if (Math.hypot(a.x - x, a.z - z) < a.r + 4) d = Math.min(d, footDist(ARENA[a.sport], ...toLocal(a, x, z), 0));
      return d;
    };
    const sh = layout.beach?.in ?? 0; // (the flat ground ends this far in from the edge: a beach slopes on from there, no grass)
    // the island's lip: outside (field ≥ 0) within d m. (Not just a shallow field: a hole in the island's middle
    // that layout.js filled reads -0.5 all over, and that's lawn.)
    const lip = (x, z, d) => {
      for (let a = 0; a < 8; a++) if (layout.field(r, x + Math.cos(a * 0.785) * d, z + Math.sin(a * 0.785) * d) + sh >= 0) return true;
      return false;
    };
    const onLand = (x, z) => {
      const f = layout.field(r, x, z) + sh;
      return f < -1.2 || (f < 0 && !lip(x, z, 1.2));
    };
    const mask = new Uint8Array(w * h); // 0 no, 1 check each point, 2 all clear
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = b.x0 + (i + 0.5) * R, z = b.z0 + (j + 0.5) * R;
        const f = layout.field(r, x, z) + sh;
        if (f > 0.4) continue;
        const ag = arenaGap(x, z);
        if (ag < -half) continue; // (well inside a stadium)
        const clear = (f < -3 || (f < 0 && !lip(x, z, 1.2 + half))) && roadGap(x, z) > ROAD + half && keepGap(x, z) > half && ag > 0.3 + half && !mine.some((p) => Math.hypot(p.x - x, p.z - z) < (p.fit + 1.2) * 1.42 + half) && !tiles.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + half);
        mask[j * w + i] = clear ? 2 : 1;
      }
    // trunks, rocks and pillars (each listed in the mask cells it reaches; those cells check every clump)
    const solids = new Map();
    for (const t of taken) {
      if (t[2] < 1) continue;
      const s = [t[0], t[1], Math.max(0.85, (t[2] - 1) * 0.9)], reach = s[2] * 1.4;
      for (let j = Math.floor((t[1] - reach - b.z0) / R); j <= Math.floor((t[1] + reach - b.z0) / R); j++)
        for (let i = Math.floor((t[0] - reach - b.x0) / R); i <= Math.floor((t[0] + reach - b.x0) / R); i++) {
          if (i < 0 || j < 0 || i >= w || j >= h) continue;
          const k = j * w + i;
          if (!solids.has(k)) solids.set(k, []);
          solids.get(k).push(s);
        }
    }
    const cell = (x, z) => {
      const i = Math.floor((x - b.x0) / R), j = Math.floor((z - b.z0) / R);
      return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i;
    };
    const inSolid = (k, x, z, s) => solids.get(k)?.some((t) => (t[0] - x) ** 2 + (t[1] - z) ** 2 < (t[2] * s) ** 2) ?? false;
    /** Grass at (x, z)? */
    const ok = (x, z) => {
      const k = cell(x, z);
      if (k < 0 || !mask[k]) return false;
      if (mask[k] === 1 && (!onLand(x, z) || roadGap(x, z) < ROAD || keepGap(x, z) < 0 || arenaGap(x, z) < 0.3 || standing(x, z) || onPlot(x, z))) return false;
      return !inSolid(k, x, z, 1);
    };
    /** A flower at (x, z)? (pad: its own room) */
    const okFlower = (x, z, pad = 0.3) => {
      const k = cell(x, z);
      if (k < 0 || !mask[k] || !onLand(x, z) || avoid(x, z, pad) || arenaGap(x, z) < pad + 0.3) return false;
      return !inSolid(k, x, z, 1.4) && !standing(x, z) && !onPlot(x, z);
    };
    return { b, R, w, h, mask, solid: solids, ok, okFlower };
  }

  function addFlower(sp, x, z, rnd, tint, lean) {
    const S = SPECIES[sp];
    const sc = S.scale[0] + (S.scale[1] - S.scale[0]) * rnd();
    const la = rnd() * Math.PI * 2, lm = 0.03 + rnd() * 0.12;
    const c = new THREE.Color(tint);
    const hsl = {};
    c.getHSL(hsl);
    c.setHSL((hsl.h + (rnd() - 0.5) * 0.05 + 1) % 1, Math.min(1, hsl.s * (0.9 + rnd() * 0.15)), Math.min(0.96, Math.max(0.2, hsl.l + (rnd() - 0.5) * 0.1)));
    fl.push(x, z, rnd() * Math.PI * 2, sc, Math.cos(la) * lm + lean[0], Math.sin(la) * lm + lean[1], S.stiff * (0.85 + rnd() * 0.3), c.r, c.g, c.b, SPECIES_IDS.indexOf(sp), rnd());
  }

  /** Plants region r: its grass, and its flowers in drifts round `spots` (props.js's old flower spots) and on their own. */
  let buildMs = 0, grassMs = 0;
  const buildParts = {};
  const growing = []; // grass still to plant: [region, grower, seed, row from, row to]
  const growers = {};
  let planter = false;
  async function grow() {
    if (planter) return;
    planter = true;
    await curtain();
    const p = world?.player?.pos, off = ([, g, , j]) => Math.hypot(Math.max(g.b.x0 - p.x, 0, p.x - g.b.x1), Math.max(g.b.z0 + j * g.R - p.z, 0, p.z - g.b.z0 - (j + 8) * g.R));
    if (p) growing.sort((a, b) => off(a) - off(b)); // (round you first)
    for (; growing.length; growing.shift())
      for (const steps = meadow.planting(...growing[0]); ; await breath()) { // (a row at a time, a picture in between: engine/breath.js)
        const t0 = performance.now(), { done } = steps.next();
        grassMs += performance.now() - t0;
        if (done) break;
      }
    planter = false;
  }
  function region(r, opts) {
    const t0 = performance.now();
    plantRegion(r, opts);
    buildMs += performance.now() - t0;
    buildParts[r] = Math.round(performance.now() - t0);
  }
  function plantRegion(r, { taken = [], spots = [] } = {}) {
    const mix = MIX[r] ?? biomeOf(r)?.flowers; // (a Crystal Palace district's: biomes.js)
    if (!mix) return;
    const grow = grower(r, taken);
    growers[r] = grow;
    const { b, okFlower } = grow;
    // the grass grows after the world is up, a few rows at a time (finish() starts it)
    const seed = Math.floor(hash01(`grass:${r}`, 5) * 1e9);
    for (let j = 0; j < grow.h; j += 8) growing.push([r, grow, seed, j, j + 8]);
    const rnd = rng(Math.floor(hash01(`flora:${r}`, 9) * 1e9));
    let centres = spots;
    if (!centres.length) {
      // no old spots (the Frontier): a few drifts of its own
      centres = [];
      for (let k = 0; k < 600 && centres.length < 22; k++) {
        const x = b.x0 + rnd() * (b.x1 - b.x0), z = b.z0 + rnd() * (b.z1 - b.z0);
        if (okFlower(x, z, 0.6)) centres.push([x, z]);
      }
    }
    const near = (x, z, list, d) => {
      for (let i = list.length - 12 * 40; i < list.length; i += 12) if (i >= 0 && (list[i] - x) ** 2 + (list[i + 1] - z) ** 2 < d * d) return true;
      return false;
    };
    centres.forEach(([cx, cz], i) => {
      const sp = pickW(mix, rnd());
      const pal = SPECIES[sp].palettes;
      const tint = pal[Math.floor(rnd() * pal.length)];
      const drift = r === "frontier" || biomeOf(r)?.flowerDrift || i % 3 === 0;
      // a drift leans a little one way together (the wind it grew in)
      const la = rnd() * Math.PI * 2, lean = [Math.cos(la) * 0.05, Math.sin(la) * 0.05];
      if (!drift) {
        if (okFlower(cx, cz)) addFlower(sp, cx, cz, rnd, tint, lean);
        return;
      }
      const sparse = r === "frontier" || biomeOf(r)?.flowerDrift;
      const n = (sparse ? 3 : 5) + Math.floor(rnd() * (sparse ? 5 : 9));
      const rad = 0.7 + n * 0.17;
      for (let k = 0, made = 0; k < n * 6 && made < n; k++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * rad;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (!okFlower(x, z) || near(x, z, fl, 0.3)) continue;
        addFlower(sp, x, z, rnd, tint, lean);
        made++;
      }
    });
  }

  // --- the flowers' meshes: near and mid per species, far shared -------------------------------------------------------
  let F = null; // { n, inst, lean, tint, sp, rank, meshes: [{ mesh, …, band, sp }] }
  function buildFlowers() {
    const n = fl.length / 12;
    const inst = new Float32Array(n * 4), lean = new Float32Array(n * 4), tint = new Float32Array(n * 3), sp = new Uint8Array(n), rank = new Float32Array(n), gone = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 12;
      inst.set([fl[o], fl[o + 1], fl[o + 2], fl[o + 3]], i * 4);
      lean.set([fl[o + 4], fl[o + 5], fl[o + 6], 0], i * 4);
      tint.set([fl[o + 7], fl[o + 8], fl[o + 9]], i * 3);
      sp[i] = fl[o + 10];
      rank[i] = fl[o + 11];
    }
    const mat = flowerMaterial(shared);
    const make = (parts, name, cap) => {
      const src = mergeGeometries(parts, false);
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = src.index;
      for (const k of ["position", "normal", "color", "aPart"]) geo.setAttribute(k, src.attributes[k]);
      const att = (w) => new THREE.InstancedBufferAttribute(new Float32Array(cap * w), w).setUsage(THREE.DynamicDrawUsage);
      const a = { inst: att(4), lean: att(4), tint: att(3) };
      geo.setAttribute("aInst", a.inst);
      geo.setAttribute("aLean", a.lean);
      geo.setAttribute("aTint", a.tint);
      geo.instanceCount = 0;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      group.add(mesh); // visible with no instances until the first update: renderer.compile() builds its program up front
      return { mesh, geo, ...a, atts: [[a.inst, 4], [a.lean, 4], [a.tint, 3]], cap, tris: src.index.count / 3, fill: 0, hash: 0, drawn: -1 };
    };
    const cap = Math.max(16, n);
    const meshes = [];
    const bySp = SPECIES_IDS.map((id) => ({ near: make(SPECIES[id].build(2), `flower-${id}-near`, Math.min(cap, 600)), mid: make(SPECIES[id].build(1), `flower-${id}-mid`, cap) }));
    for (const s of bySp) meshes.push(s.near, s.mid);
    const far = make(farFlower(), "flower-far", cap);
    meshes.push(far);
    F = { n, inst, lean, tint, sp, rank, gone, bySp, far, meshes, mat };
  }

  // --- each frame ---------------------------------------------------------------------------------------------------------
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const fstat = { near: 0, mid: 0, far: 0, triangles: 0 };
  function updateFlowers(camera, range, tier, phone) {
    if (!F) return fstat;
    camera = seeing(camera);
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    const nearR = tier >= 3 ? 16 : tier === 2 ? 11 : 7;
    const midR = tier >= 3 ? 50 : tier === 2 ? 36 : 24;
    const keepFar = (tier >= 3 ? 1 : tier === 2 ? 0.7 : 0.45) * (phone ? 0.75 : 1);
    const cx = camera.position.x, cz = camera.position.z, up = Math.max(0, camera.position.y - 30);
    for (const m of F.meshes) (m.fill = 0), (m.hash = 0x811c9dc5);
    fstat.near = fstat.mid = fstat.far = 0;
    for (let i = 0; i < F.n; i++) {
      if (F.gone[i]) continue;
      const x = F.inst[i * 4], z = F.inst[i * 4 + 1];
      const dx = x - cx, dz = z - cz;
      const d = Math.sqrt(dx * dx + dz * dz + up * up * 0.5);
      if (d > range) continue;
      const band = d < nearR ? 0 : d < midR ? 1 : 2;
      if (band > 0 && F.rank[i] > (band === 1 ? Math.min(1, keepFar * 1.25) : keepFar * Math.min(1, (range - d) / 25))) continue;
      sphere.center.set(x, 0.35, z);
      sphere.radius = 0.7;
      if (!frustum.intersectsSphere(sphere)) continue;
      const s = F.bySp[F.sp[i]];
      const m = band === 0 ? s.near : band === 1 ? s.mid : F.far;
      if (m.fill >= m.cap) continue;
      const k = m.fill++;
      // straight into the band's buffers (the same flowers in the same order write the same bytes)
      const ia = m.inst.array, la = m.lean.array, ta = m.tint.array;
      for (let f = 0; f < 4; f++) (ia[k * 4 + f] = F.inst[i * 4 + f]), (la[k * 4 + f] = F.lean[i * 4 + f]);
      for (let f = 0; f < 3; f++) ta[k * 3 + f] = F.tint[i * 3 + f];
      m.hash = Math.imul(m.hash ^ (i + 1), 16777619);
      if (band === 0) fstat.near++;
      else if (band === 1) fstat.mid++;
      else fstat.far++;
    }
    fstat.triangles = 0;
    for (const m of F.meshes) {
      fstat.triangles += m.fill * m.tris;
      m.mesh.visible = m.fill > 0;
      m.geo.instanceCount = m.fill;
      const h = m.hash ^ m.fill;
      if (h === m.drawn) continue;
      m.drawn = h;
      for (const [a, w] of m.atts) {
        a.clearUpdateRanges();
        if (!m.fill) continue;
        a.addUpdateRange(0, m.fill * w);
        a.needsUpdate = true;
      }
    }
    return fstat;
  }

  // the push field's feet: you, and the nearest players, NPCs and creatures; the rings where anyone lands
  let world = null, push = null, last = 0, lastT = 0, clearAt = 0, idleFor = 0;
  // what stands on the islands but comes after them (polled once a second until it's there, then mown once):
  // the quirks publish their ground (fun/quirk-place.js groundOf: each quirk's footprint, its towers, the duck's
  // spots), and the sky's launch pads stand 3.75 m wide (pads.js; sky.json pads)
  const clearings = [
    { done: false, spots: () => (typeof window !== "undefined" ? window.metaQuirks?.plan?.ground : null) },
    { done: false, spots: () => world?.pads?.pads?.map((p) => ({ x: p.x, z: p.z, r: 4.1 })) },
  ];
  /** Over an island the plants grow on, or in grass someone else planted (grassAlso)? (Town and Forge Peak have no meadow.) */
  const also = [];
  const grassy = (x, z) => {
    const r = layout.islandAt(x, z);
    return Boolean(r && MIX[r]) || also.some((f) => f(x, z));
  };
  const pushers = Array.from({ length: 8 }, () => ({ x: 0, z: 0, r: 0, s: 0, dx: 0, dz: 0, fwd: 0 }));
  const rings = Array.from({ length: 4 }, () => ({ x: 0, z: 0, r: 0, s: 0, age: 0, dur: 0, r0: 0, r1: 0, s0: 0, on: false }));
  const liveRings = [];
  const seen = new Map(); // entity id → { x, y, z, vx, vz, vy, air }
  const nearIds = new Array(7).fill(null), nearD = new Float64Array(7);
  const range = { grass: 75, flowers: 120 };
  const stat = { grass: null, flowers: null, pushers: 0, rings: 0 };
  const phone = lightChip();

  function ring(x, z, impact, pound) {
    let slot = rings.find((g) => !g.on) ?? rings.reduce((a, b) => (a.age > b.age ? a : b));
    Object.assign(slot, { x, z, age: 0, on: true, r0: 0.35, r1: 1.4 + impact * 2.4 + (pound ? 1.6 : 0), s0: 0.55 + impact * 0.85 + (pound ? 0.35 : 0), dur: 0.5 + impact * 0.35 + (pound ? 0.2 : 0) });
    slot.r = slot.r0;
    slot.s = slot.s0;
  }
  // the world it grows in: when it's up (or at once: a World Kit world's ground is built after, and again as it's edited)
  function attach(w) {
    if (world === w) return;
    world = w;
    try {
      push = createPushField(w.engine.renderer, { size: 64, res: 256 });
      push.warm();
    } catch (e) {
      console.warn("plants: no push field", e);
    }
    w.flora = api;
  }
  bus.on("ready", ({ world: w }) => attach(w));
  bus.on("land", ({ impact = 0, pound = false, p }) => {
    if (p && p.y < 0.8 && grassy(p.x, p.z)) ring(p.x, p.z, Math.min(1, impact), pound);
  });

  /** One foot (or a rocket's downdraft) on the grass: into the next free pusher slot. */
  function foot(n, x, y, z, vx, vz, flying, run) {
    if (n >= pushers.length || y < -0.6) return n;
    const sp = Math.hypot(vx, vz), dx = sp > 0.3 ? vx / sp : 0, dz = sp > 0.3 ? vz / sp : 0;
    const P = pushers[n];
    P.x = x;
    P.z = z;
    P.dx = dx;
    P.dz = dz;
    if (flying) {
      // flying low: the flame's downdraft flattens a wide circle (harder the lower and faster)
      if (y > 9) return n;
      const k = 1 - y / 9;
      P.r = 1.6 + 3.2 * k;
      P.s = 1.15 * Math.pow(k, 0.7) * (1 + Math.min(sp, 20) / 30);
      P.fwd = 0.25;
      return n + 1;
    }
    if (y > 0.9) return n;
    // on foot: walking parts the grass round your feet, running (and nitro) pushes wider and harder, with a bow wave
    const v = Math.min(sp, 14) + (run ? 1.5 : 0);
    P.r = 0.95 + v * 0.07;
    P.s = (0.6 + v * 0.06) * (1 - y / 0.9);
    P.fwd = Math.min(1, sp / 9) * 0.6;
    return n + 1;
  }
  // the others near you, the nearest seven kept in order (no allocation: fixed slots)
  let fp = null, fdt = 0;
  const NEAR = 7;
  function other(e) {
    const q = e.root.position;
    const d = (q.x - fp.x) ** 2 + (q.z - fp.z) ** 2;
    if (d > 30 * 30) return;
    let s = seen.get(e);
    if (!s) seen.set(e, (s = { x: q.x, y: q.y, z: q.z, vx: 0, vz: 0, vy: 0, air: false }));
    const k = Math.min(1, fdt * 10), idt = 1 / Math.max(fdt, 1e-3);
    s.vx += ((q.x - s.x) * idt - s.vx) * k;
    s.vz += ((q.z - s.z) * idt - s.vz) * k;
    s.vy += ((q.y - s.y) * idt - s.vy) * k;
    s.x = q.x;
    s.y = q.y;
    s.z = q.z;
    // a landing (a jump or a fall that came down) rings the grass too
    const air = q.y > 0.6;
    if (s.air && !air && s.vy < -2.5 && grassy(q.x, q.z)) ring(q.x, q.z, Math.min(1, -s.vy / 14), false);
    s.air = air;
    let at = Math.min(nearN, NEAR);
    while (at > 0 && nearD[at - 1] > d) at--;
    if (at >= NEAR) return;
    for (let i = Math.min(nearN, NEAR - 1); i > at; i--) (nearIds[i] = nearIds[i - 1]), (nearD[i] = nearD[i - 1]);
    nearIds[at] = e;
    nearD[at] = d;
    nearN = Math.min(NEAR, nearN + 1);
  }
  let nearN = 0;

  function feel(dt) {
    let n = 0;
    const pl = world.player, p = pl.pos;
    if (grassy(p.x, p.z)) n = foot(n, p.x, p.y, p.z, pl.vel.x, pl.vel.z, pl.flying, world.controls?.state?.runNow);
    // the others near you (the nearest seven), their speed from how far they moved
    nearN = 0;
    fp = p;
    fdt = dt;
    world.entities?.each(other);
    for (let i = 0; i < nearN; i++) {
      const e = nearIds[i], s = seen.get(e);
      if (!grassy(s.x, s.z)) continue;
      n = foot(n, s.x, s.y, s.z, s.vx, s.vz, Boolean(e.avatar?.motion?.fly), false);
    }
    if (seen.size > 64) for (const e of seen.keys()) if (!e.root.parent) seen.delete(e);
    for (let i = n; i < pushers.length; i++) pushers[i].s = 0;
    // the rings grow and fade
    liveRings.length = 0;
    for (const g of rings) {
      if (!g.on) continue;
      g.age += dt;
      if (g.age >= g.dur) {
        g.on = false;
        continue;
      }
      const k = g.age / g.dur;
      g.r = g.r0 + (g.r1 - g.r0) * (1 - (1 - k) ** 2);
      g.s = g.s0 * (1 - k) ** 1.5;
      liveRings.push(g);
    }
    stat.pushers = n;
    stat.rings = liveRings.length;
    return n;
  }

  const api = {
    wind,
    meadow,
    shared,
    group,
    region,
    /** ms added to the UTC clock the gusts are drawn from (tests and photos: bring a gust to you). */
    clockShift: 0,
    /** × the breeze and the gusts (weather/index.js: a windy day bends the grass, flowers and trees further). */
    windK: 1,
    /**
     * More grass the push field should feel feet in (fun/grass.js: the Glitchlings' tall grass, Send Town's too):
     * fn(x, z) → true where it grows. Returns a function that takes it back.
     */
    grassAlso(fn) {
      also.push(fn);
      return () => also.splice(also.indexOf(fn) >>> 0, 1);
    },
    /** The push field's bend and its velocity at (x, z) now, read back from the GPU (tests only: it stalls the frame). */
    pushAt(x, z) {
      if (!push || !world) return null;
      return push.read(world.engine.renderer, x, z);
    },
    attach,
    /** Lets the world go (a World Kit world's ground built again: this one's done). */
    detach() {
      push?.dispose?.();
      push = null;
      if (world?.flora === api) world.flora = null;
      world = null;
    },
    /** Builds the meshes once every region is planted. */
    finish() {
      const t0 = performance.now();
      if (placed) {
        const rnd = rng(0x5eed);
        for (const f of placed.flowers ?? []) if (SPECIES[f.sp]) addFlower(f.sp, f.x, f.z, rnd, f.tint ?? SPECIES[f.sp].palettes[Math.floor(rnd() * SPECIES[f.sp].palettes.length)], [0, 0]);
        meadow.plantAt(placed.grass ?? [], placed.look ?? null);
      }
      meadow.build(group, shared);
      buildParts.meadow = Math.round(performance.now() - t0);
      buildFlowers();
      buildParts.flowers = Math.round(performance.now() - t0) - buildParts.meadow;
      buildMs += performance.now() - t0;
      setTimeout(grow, 0);
    },
    /** Every frame (props.update): t is the world's clock (0 under reduced motion). */
    update(t) {
      const now = performance.now();
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const reduced = reducedMotion();
      if (!reduced) lastT = t;
      wind.update(Date.now() + api.clockShift, lastT, reduced ? 0 : api.windK);
      if (!world) return;
      const n = feel(dt);
      // the push field runs while anyone is on the plants (and 3 s after, for the last spring back)
      idleFor = n || liveRings.length ? 0 : idleFor + dt;
      if (push && !SEE.room && idleFor < 3) { // (in VR's waiting room it would stand still for every shader asked for before this one)
        push.update(dt, world.player.pos.x, world.player.pos.z, pushers, liveRings, reduced ? 0 : 1);
        shared.uPush.value = push.uniforms.uPush.value;
        shared.uPushWin.value.copy(push.uniforms.uPushWin.value);
      }
      // the light: anthers, seed discs and grass tips glow brighter as night falls
      const night = world.daynight?.state ? world.daynight.state.night : 1;
      shared.uGlow.value = 0.32 + 1.9 * night;
      shared.uTipGlow.value = 0.02 + 0.2 * night;
      shared.uPetal.value = 0.04 + 0.14 * night;
      // things set down after the plants grew (the quirks, the launch pads): mown from under them once they're up
      if (clearings.some((c) => !c.done) && now > clearAt) {
        clearAt = now + 1000;
        for (const c of clearings) {
          if (c.done) continue;
          const spots = c.spots();
          if (spots?.length) (c.done = true), api.mow(spots);
        }
      }
      const tier = world.engine.tier, cam = world.camera;
      stat.grass = meadow.update(cam, range.grass, tier, phone);
      stat.flowers = updateFlowers(cam, range.flowers, tier, phone);
    },
    /** props.cull's reach: grass to `near`, flowers to `far` (both scaled by the quality tier). */
    cull(cam, far, near) {
      range.grass = near;
      range.flowers = Math.min(far * 0.75, 120 * Math.max(1, VIEW.k));
    },
    /**
     * Mows circles [{ x, z, r }]: the grass and flowers there go, for good (something was set down on them: a
     * quirk's stage, a tower). Anything that places things on the islands after the world is up calls this.
     */
    mow(spots) {
      if (!spots?.length) return;
      meadow.mow(spots);
      if (!F) return;
      let any = false;
      for (let i = 0; i < F.n; i++) {
        const x = F.inst[i * 4], z = F.inst[i * 4 + 1];
        if (!F.gone[i] && spots.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < s.r * s.r)) (F.gone[i] = 1), (any = true);
      }
      if (any) for (const m of F.meshes) m.drawn = -1;
    },
    /** May plants grow at (x, z) in region r? { mask (0 no, 1 edge, 2 clear), ok, avoid } (tests). */
    growsAt(r, x, z) {
      const g = growers[r];
      if (!g) return null;
      const i = Math.floor((x - g.b.x0) / g.R), j = Math.floor((z - g.b.z0) / g.R);
      return { mask: g.mask[j * g.w + i], grass: g.ok(x, z), flower: g.okFlower(x, z), avoid: avoid(x, z, 0.4), solids: g.solid.get(j * g.w + i)?.length ?? 0 };
    },
    /** The flower nearest (x, z) (of one species, if given): { x, z, species, d } (tests and photo spots). */
    nearestFlower(x, z, species = null) {
      let best = null, bd = Infinity;
      for (let i = 0; F && i < F.n; i++) {
        if (F.gone[i] || (species && SPECIES_IDS[F.sp[i]] !== species)) continue;
        const d = Math.hypot(F.inst[i * 4] - x, F.inst[i * 4 + 1] - z);
        if (d < bd) (bd = d), (best = { x: F.inst[i * 4], z: F.inst[i * 4 + 1], species: SPECIES_IDS[F.sp[i]], d });
      }
      return best;
    },
    /** What the plants are doing (tests, ?debug). */
    stats() {
      return {
        grass: { ...(stat.grass ?? {}), planted: meadow.total, growing: growing.length, plantMs: Math.round(grassMs) },
        flowers: { ...(stat.flowers ?? {}), planted: F?.n ?? 0 },
        gusts: wind.gusts.map((g) => ({ k: g.k, age: +g.age.toFixed(1), amp: +g.amp.toFixed(2), heading: +((g.heading * 180) / Math.PI).toFixed(0), front: +g.front.toFixed(0) })),
        pushers: stat.pushers,
        rings: stat.rings,
        push: Boolean(push),
        range: { ...range },
        buildMs: Math.round(buildMs),
        buildParts,
      };
    },
  };
  if (typeof window !== "undefined") window.metaFlora = api;
  return api;
}
