// The Christmas trees (xmas.js's decorations): a real fir's shape, not stacked cones. Whorls of boughs round a bark trunk,
// each bough drooping and turning up at its tip, each a different length (gaps and all, as a grown tree has), clad in a
// run of needle sprays that follow its curve: cards cut from a fir-spray texture drawn here, a few tilted for depth, side
// sprays off the longer ones, short twigs between the whorls and a dark core inside so it never shows daylight through.
// The plants' own material (trees.js) shades them: the same wind and sunlight through the needles as every tree in the
// world, snow lying on the sprays' top faces (thicker on the ski plazas' trees), and the string lights warming the
// needles round them at night. Glossy baubles (an outdoor sky in their reflections), a Send star on top (gold, the Send
// mark on a badge on both its faces, shining softly at night), presents on a red skirt.
//
// Every tree is one model, instanced (scaled to its height), so they are a handful of draws however many stand:
//   near    the full fir and its shadow, the baubles, the presents and their shadow
//   far     a lighter fir (fewer, bigger sprays) for every tree past `near`, in one draw
//   stars   two draws for every tree up (the star, its badges); the lights: every bulb in one cloud of glow sprites
// meta.stream (stream.js) says which trees are near, far or off; the instance lists are rebuilt only when that changes.
//
// Only the trunk is solid (xmas.js, as every tree's in trees.js), so you can run into a fir and through it. The boughs part
// round you and spring back past rest when you're out (a spring per tree, the grass's: grass.js); it shakes as you go in
// and again every half second you push through (trees.js's shake), rustles, and snow puffs off; the baubles and lights ride
// the same motion. While you're in one, the boughs between the camera and you go see-through for you (clear along the
// line to you and round the camera, dithered at the edge; the baubles and bulbs there tucked away). Each tree's motion (its shake, the parting, its root) is a column of a small float texture that the firs',
// baubles' and bulbs' shaders read by its tree's slot, so a touch writes a few floats, not every ornament's.
//
//   const firs = createFirs({ meta, gift });   gift(i, size): a present's model (xmas.js)
//   firs.add({ x, y, z, H, yaw, snow });        each tree (H m tall, snow 0..1): its spot, with .gifts (the presents' feet)
//   firs.addBulbs([[x, y, z, size, colour]]);   more glow sprites, always on (the bridges' strings)
//   firs.finish();                              after the last
//   firs.update(dt, t, reduced);                every frame (who's in the boughs: you and the others near you)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { builder, tube } from "./trees.js";
import { rng } from "./layout.js";
import { PAL, paint, toy } from "./mats.js";
import { Chip } from "./sounds.js";
import { smooth, lerp } from "../helpers.js";
import { lightChip } from "../vr/see.js";

export const FIR = {
  H: 13, // m: the model's own height (each tree is that scaled)
  near: 120, // m: the full fir inside this (stream.js scales it with the quality tier)
  far: 1400, // m: the lighter one out to here
  slots: 63, // trees at most (the lights' on/off list)
};
const TAU = Math.PI * 2;
const H = FIR.H;
const Y0 = 0.11 * H; // the lowest whorl (the trunk shows under it)
const TOP = 0.93 * H; // the leader's foot
const RB = 0.27 * H; // the boughs' reach at the lowest whorl (a spruce's slim build: a town square has only so much room)
// the string lights: warm white mostly, some amber and gold (old filament bulbs, not LEDs)
const WARM = ["#ffd08a", "#ffd08a", "#ffd08a", "#ffc675", "#ffb14e", "#ffe2a8"];
// the baubles: reds, golds, silver and a midnight blue
const BAUBLES = ["#b3121f", "#c8102e", "#8e0c1a", "#d9a520", "#e8c66a", "#c9ced6", "#1c3f8f"];

const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

// --- giving way -----------------------------------------------------------------------------------------------------------
// R: how far round a body the boughs give (m); push: how far they move at most (m); body: a Sendling's height; the spring
// pulling them aside (stiff, nearly critical) and letting go (soft, past rest and back: grass.js's); shake: how hard a bump
// shakes a fir (trees.js's species `shake`: a big fir is stiffer than an oak); trunk: its solid core's radius (× its height)
export const PART = { R: 1.6, push: 0.85, body: 1.75, kIn: 260, kOut: 70, damp: 0.28, shake: 0.45, trunk: 0.024 };
const MO_W = FIR.slots + 1; // the motion texture's columns: one per tree slot (0: none)
// each tree's motion, by its slot: row 0 its shake (direction x, z, strength, start), row 1 the parting (its centre x, y, z
// in the world, the spring's value), row 2 its root (x, y, z, scale)
const MOTION_GLSL = /* glsl */ `
uniform sampler2D uXmasMo;
uniform float uXmasT, uXmasAny;
vec4 xmasRow(float slot, float row) { return texture2D(uXmasMo, vec2((slot + 0.5) / ${MO_W}.0, (row + 0.5) / 3.0)); }
// the boughs round a body pushed aside: away from its axis (most at its middle, none over its head or under its feet),
// as far as the spring has them (past rest and back as it lets go), and a quiver round where it went in while the tree
// shakes; wp a point of the tree in that slot (world), free how far it may move (0 at the trunk, 1 out in the boughs)
vec3 xmasPart(float slot, vec3 wp, float free) {
  vec4 P = xmasRow(slot, 1.0), S = xmasRow(slot, 0.0);
  float age = uXmasT - S.w;
  float q = age >= 0.0 && age < 3.0 ? S.z * exp(-age * 3.0) : 0.0;
  vec2 d = wp.xz - P.xz;
  float dh = length(d), dy = wp.y - P.y;
  vec2 rad = dh > 1e-3 ? d / dh : vec2(0.0);
  float m = ${PART.push} * (1.0 - smoothstep(0.0, ${PART.R}, dh)) * (1.0 - smoothstep(0.9, 2.1, abs(dy))) * P.w * free;
  vec3 o = vec3(rad.x * m, sign(dy) * m * 0.25, rad.y * m);
  float near = 1.0 - smoothstep(0.5, 2.8, length(vec3(d.x, dy * 0.7, d.y)));
  o.xz += S.xy * q * near * free * 0.16 * sin(age * 17.0 + dot(wp, vec3(3.1, 2.3, 1.7)));
  return o;
}
// an ornament at p: the tree's shake at its height (trees.js's bend, by the model's bend weight), the parting, and hang
// more swing on its thread
vec3 xmasMove(float slot, vec3 p, float hang) {
  vec4 R = xmasRow(slot, 2.0), S = xmasRow(slot, 0.0);
  float age = uXmasT - S.w;
  float shk = age >= 0.0 && age < 4.0 ? S.z * exp(-age * 2.4) : 0.0;
  vec2 b = S.xy * shk * sin(age * 13.0) * 0.5;
  float bw = 0.55 * pow(max(0.0, p.y - R.y) / (${FIR.H}.0 * R.w), 1.8);
  vec3 o = vec3(b.x, -dot(b, b) * 0.3, b.y) * bw * R.w;
  o.xz += S.xy * shk * hang * R.w * sin(age * 7.0 + p.x * 3.0 + p.z * 2.0);
  return o + xmasPart(slot, p, smoothstep(0.35, 0.9, length(p.xz - R.xz) / R.w));
}
`;
// the see-through while you're in a fir (or the camera is): how far into it a point is (0..1), the line from the camera to
// you (wider at the camera, nothing behind you) and a ball round the camera (no wall of needles on the lens)
const SEE_GLSL = /* glsl */ `
uniform vec4 uXmasSee;
float xmasSeeAt(vec3 p) {
  if (uXmasSee.w < 0.01) return 0.0;
  vec3 ab = uXmasSee.xyz - cameraPosition, ap = p - cameraPosition;
  float see = smoothstep(2.1, 1.6, length(ap));
  float t = dot(ap, ab) / max(dot(ab, ab), 1e-3);
  if (t < 1.05) {
    t = clamp(t, 0.0, 1.0);
    float R = mix(1.5, 1.0, t);
    see = max(see, smoothstep(R, R * 0.75, length(ap - ab * t)));
  }
  return uXmasSee.w * see;
}
`;

/** The crown's reach at height y (m, the model's): a fir's taper, a little full in the middle. */
export function reach(y) {
  const t = Math.min(1, Math.max(0, (y - Y0) / (TOP - Y0)));
  return RB * Math.pow(1 - t, 0.92) * (1 + 0.07 * Math.sin(t * Math.PI)) + 0.12;
}

/**
 * Is a body PART.body tall standing at (x, y, z) (its feet) in the boughs of tree tr ({ x, y, z, k: its scale, H: its
 * height }): under its top, its head over the lowest tips, inside its taper at its middle (`pad` m more)?
 */
export function inBoughs(tr, x, y, z, pad = 0) {
  const k = tr.k;
  if (y + PART.body < tr.y + (Y0 - 0.6) * k || y > tr.y + tr.H) return false;
  const yc = Math.min(TOP, Math.max(Y0, (y + PART.body * 0.5 - tr.y) / k)), r = reach(yc) * k + pad;
  return (x - tr.x) ** 2 + (z - tr.z) ** 2 < r * r;
}

/** One step (dt s) of a tree's parting spring s ({ S, V }) toward T (1: someone in it, 0: let go); calm under reduced motion. */
export function partSpring(s, T, dt, reduced = false) {
  const pushing = Math.abs(T) > Math.abs(s.S), K = pushing ? PART.kIn : PART.kOut, C = 2 * Math.sqrt(K) * (pushing ? 0.85 : reduced ? 1 : PART.damp), h = dt * 0.5;
  for (let j = 0; j < 2; j++) {
    s.V += (K * (T - s.S) - C * s.V) * h;
    s.S += s.V * h;
  }
  if (T === 0 && Math.abs(s.S) < 0.01 && Math.abs(s.V) < 0.08) s.S = s.V = 0; // (under a centimetre: at rest)
  return s;
}

// --- the fir-spray texture ---------------------------------------------------------------------------------------------------
// 256 × 512: one spray, its twig up the middle from the base (the bottom) to the tip, close side shoots swept forward,
// dense flat needles both sides, the new growth lighter at the ends. Colour in rgb, the cut-out in alpha (colour bled
// under it); its own mipmaps keep the cut-out's coverage, so a fir far off stays as full as one near (no thinning out).
const TW = 256, TH = 512;
let firTex = null;
export function firTexture() {
  if (firTex) return firTex;
  const col = document.createElement("canvas"), msk = document.createElement("canvas");
  col.width = msk.width = TW;
  col.height = msk.height = TH;
  const C = col.getContext("2d"), M = msk.getContext("2d");
  C.fillStyle = "hsl(150,32%,22%)";
  C.fillRect(0, 0, TW, TH);
  M.fillStyle = "#000";
  M.fillRect(0, 0, TW, TH);
  const r = rng(122501);
  const line = (x0, y0, x1, y1, w, fill) => {
    for (const [g, isMask] of [[C, false], [M, true]]) {
      g.strokeStyle = isMask ? "#fff" : fill;
      g.lineWidth = w;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
  };
  // needles along a twig from (x0, y0) to (x1, y1): both sides, swept toward the tip, shorter and lighter toward it
  const twig = (x0, y0, x1, y1, nl, w) => {
    const len = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
    line(x0, y0, x1, y1, w, "#4b3a22");
    const n = Math.round(len / 1.7);
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, px = x0 + (x1 - x0) * u, py = y0 + (y1 - y0) * u;
      const tip = smooth(0.7, 1, u);
      for (const side of [-1, 1]) {
        const na = a + side * (1.05 + r() * 0.4 - u * 0.3), l = nl * (1 - u * 0.3) * (0.8 + r() * 0.4);
        const hue = 146 + r() * 14 - tip * 24, sat = 30 + r() * 16 + tip * 16, lig = 16 + r() * 13 + u * 6 + tip * 13;
        line(px, py, px + Math.cos(na) * l, py + Math.sin(na) * l, 2.8, `hsl(${hue},${sat}%,${lig}%)`);
      }
    }
  };
  // the side shoots (alternate, close, longest at the base), then the main twig over them
  const cx = TW / 2, base = TH - 6, tip = 12;
  for (let i = 0; i < 24; i++) {
    const u = 0.03 + i * 0.039, side = i % 2 ? -1 : 1;
    const sx = cx + Math.sin(u * 2.2) * 5, sy = base - u * (base - tip);
    const len = (1 - u * 0.78) * 104 * (0.85 + r() * 0.3), ang = -Math.PI / 2 + side * (0.8 + r() * 0.25);
    const ex = Math.max(12, Math.min(TW - 12, sx + Math.cos(ang) * len)), ey = sy + Math.sin(ang) * len;
    twig(sx, sy, ex, ey, 19, 2.2);
  }
  twig(cx, base, cx + Math.sin(2.2) * 5, tip, 21, 3.4);
  const cd = C.getImageData(0, 0, TW, TH).data, md = M.getImageData(0, 0, TW, TH).data;
  const data = new Uint8Array(TW * TH * 4);
  for (let i = 0; i < TW * TH; i++) {
    data[i * 4] = cd[i * 4];
    data[i * 4 + 1] = cd[i * 4 + 1];
    data[i * 4 + 2] = cd[i * 4 + 2];
    data[i * 4 + 3] = md[i * 4];
  }
  const tex = new THREE.DataTexture(data, TW, TH, THREE.RGBAFormat);
  tex.mipmaps = coverageMips(data, TW, TH);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = "firSpray";
  tex.needsUpdate = true;
  firTex = tex;
  return tex;
}

/**
 * The mip chain of an alpha-cut RGBA image, each level's alpha scaled so as much of it passes the cut (0.5) as of the full
 * image: plain box-filtered mips lose the cut-out's thin needles one level at a time, and a fir far off goes threadbare.
 */
export function coverageMips(data, w, h) {
  const cov = (a, n, k) => {
    let c = 0;
    for (let i = 0; i < n; i++) if (a[i * 4 + 3] * k >= 127.5) c++;
    return c / n;
  };
  const want = cov(data, w * h, 1);
  const levels = [{ data, width: w, height: h }];
  let src = data, sw = w, sh = h;
  while (sw > 1 || sh > 1) {
    const nw = Math.max(1, sw >> 1), nh = Math.max(1, sh >> 1), out = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++)
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sum += src[(Math.min(sh - 1, y * 2 + dy) * sw + Math.min(sw - 1, x * 2 + dx)) * 4 + c];
          out[(y * nw + x) * 4 + c] = sum / 4;
        }
    // the alpha scale that keeps the coverage (a bisection)
    let lo = 0.5, hi = 8;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (cov(out, nw * nh, mid) < want) lo = mid;
      else hi = mid;
    }
    const scaled = new Uint8Array(out);
    for (let i = 0; i < nw * nh; i++) scaled[i * 4 + 3] = Math.min(255, out[i * 4 + 3] * hi);
    levels.push({ data: scaled, width: nw, height: nh });
    (src = out), (sw = nw), (sh = nh);
  }
  return levels;
}

// --- the model ------------------------------------------------------------------------------------------------------------------
const bendW = (y) => 0.55 * Math.pow(Math.max(0, y) / H, 1.8); // (a big fir is stiff: its top sways, its foot doesn't)

/**
 * One spray: a card from s0 to s1 along a curve (s → point), `w` wide, banked `bank` round the curve, its face bent toward
 * `out` (the crown shades as one volume). `across` for a curve that runs straight up (the leader).
 */
function spray(B, curve, s0, s1, w, bank, shade, phase, out, segs = 2, across = null) {
  const ids = [];
  const seed = Math.abs(Math.sin(s0 * 91.7 + w * 13.1 + phase * 7.3)) % 1;
  for (let i = 0; i <= segs; i++) {
    const s = lerp(s0, s1, i / segs);
    const p = curve(s), q = curve(s + 0.02), b = curve(s - 0.02);
    const t = norm([q[0] - b[0], q[1] - b[1], q[2] - b[2]]);
    let ac = Math.abs(t[1]) > 0.94 && across ? across : norm(cross(t, [0, 1, 0]));
    let up = cross(ac, t);
    if (up[1] < 0) up = [-up[0], -up[1], -up[2]];
    const cb = Math.cos(bank), sb = Math.sin(bank);
    const a2 = [ac[0] * cb + up[0] * sb, ac[1] * cb + up[1] * sb, ac[2] * cb + up[2] * sb];
    const f2 = [up[0] * cb - ac[0] * sb, up[1] * cb - ac[1] * sb, up[2] * cb - ac[2] * sb];
    const o = out(p);
    const nn = norm([lerp(f2[0], o[0], 0.55), lerp(f2[1], o[1], 0.55), lerp(f2[2], o[2], 0.55)]);
    for (const side of [-1, 1]) {
      const v = add(p, a2, side * w * 0.5);
      ids.push(B.v(v, nn, [side < 0 ? 0 : 1, 1 - i / segs], shade, [bendW(v[1]), 0.22, seed, phase], [1, 0]));
    }
  }
  for (let i = 0; i < segs; i++) {
    B.tri(ids[i * 2], ids[i * 2 + 2], ids[i * 2 + 1]);
    B.tri(ids[i * 2 + 1], ids[i * 2 + 2], ids[i * 2 + 3]);
  }
}
/** Outward from the trunk at p, lifted a little: the soft normal the sprays lean toward. */
const outAt = (p) => norm([p[0], 0.45 * Math.hypot(p[0], p[2]) + 0.25, p[2]]);

/**
 * The fir's geometry (detail 2: near; 1: far) with its lights, baubles and star in the model's frame:
 * { geo, bulbs: [[x, y, z, size, colour]], baubles: [[x, y, z, r, colour]], star: [x, y, z] }.
 */
export function firModel(detail = 2, seed = 1225) {
  const r = rng(seed), B = builder(), near = detail > 1;
  const bulbs = [], baubles = [];
  const shadeOf = (k) => {
    const v = k * (0.94 + r() * 0.12);
    return [v * (0.95 + r() * 0.08), v, v * (0.93 + r() * 0.1)];
  };
  // the trunk: bark from a little flare at the foot to the leader's tip
  const bark = new THREE.Color("#5b3d2a");
  tube(B, [{ p: [0, 0, 0], r: 0.033 * H }, { p: [0, 0.25, 0], r: 0.024 * H }, { p: [0, 0.4 * H, 0], r: 0.016 * H }, { p: [0, 0.8 * H, 0], r: 0.008 * H }, { p: [0, H * 0.985, 0], r: 0.002 * H }], near ? 8 : 5, [bark.r, bark.g, bark.b], bendW, 0, r());
  // the core: a dark cone inside the boughs (no daylight through the middle of a full tree)
  {
    const deep = new THREE.Color("#1b4129"), rings = [], sides = near ? 14 : 8, n = near ? 9 : 5;
    for (let j = 0; j <= n; j++) {
      const y = lerp(Y0 + 0.15, 0.91 * H, j / n), R = reach(y) * 0.56, ring = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * TAU, rr = R * (0.88 + 0.24 * Math.abs(Math.sin(a * 2.5 + j * 1.7)));
        const sh = 0.6 + 0.4 * (j / n);
        ring.push(B.v([Math.cos(a) * rr, y, Math.sin(a) * rr], norm([Math.cos(a), 0.5, Math.sin(a)]), [20, 0], [deep.r * sh, deep.g * sh, deep.b * sh], [bendW(y), 0, 0, 0], [0, 0]));
      }
      rings.push(ring);
    }
    for (let j = 0; j < n; j++)
      for (let k = 0; k < sides; k++) {
        const a = rings[j][k], b = rings[j][k + 1], c = rings[j + 1][k], d = rings[j + 1][k + 1];
        B.tri(a, c, b);
        B.tri(b, c, d);
      }
  }
  // the boughs: a whorl every ~0.45 m (twice that far, fewer and bigger sprays, in the far model)
  const gap = near ? 0.03 * H : 0.07 * H;
  let y = Y0, phase = r() * TAU, wi = 0;
  const bough = (y, a, L, t, { twig = false } = {}) => {
    // its curve: out from the trunk, rising at first (more near the top), drooping toward the tip, the tip turned up
    const rise = lerp(0.05, 0.5, t) + (r() - 0.5) * 0.1, droop = lerp(0.2, 0.13, t) + r() * 0.06, tipUp = lerp(0.1, 0.03, t);
    const ca = Math.cos(a), sa = Math.sin(a), curl = (r() - 0.5) * 0.25;
    const curve = (s) => {
      s = Math.max(0, Math.min(1.08, s));
      const d = L * s;
      return [ca * d - sa * d * s * curl, y + L * (rise * s - droop * s * s + tipUp * Math.max(0, s - 0.7) ** 2 * 6), sa * d + ca * d * s * curl];
    };
    const ell = Math.max(0.45, Math.min(1.55, 0.3 + 0.32 * L)) * (near ? 1 : 1.7), step = ell * (near ? 0.4 : 0.7), w = ell * (near ? 0.72 : 0.8);
    const ph = r();
    let k = 0;
    for (let c = ell * 0.42; c < L - ell * 0.3 || k === 0; c += step, k++) {
      const s0 = Math.max(0.03, (c - ell * 0.55) / L), s1 = Math.min(1.06, (c + ell * 0.5) / L), along = c / L;
      const shade = shadeOf(0.5 + 0.38 * along + 0.12 * t);
      // the spray along the top, and one tilted for depth (from the side a bough is more than a flat card)
      spray(B, curve, s0, s1, w, (r() - 0.5) * 0.35, shade, ph, outAt, near ? 2 : 1);
      if (near || k % 2 === 0) spray(B, curve, s0 + 0.04, s1, w * 0.95, (k % 2 ? 1 : -1) * (0.75 + r() * 0.35), shadeOf(0.42 + 0.34 * along), ph, outAt, 1);
      if (near && L > 1.2) spray(B, curve, s0 + 0.08, s1 - 0.02, w * 0.85, (k % 2 ? -1 : 1) * (0.55 + r() * 0.3), shadeOf(0.4 + 0.32 * along), ph, outAt, 1);
      // side shoots off the longer boughs, swept forward and drooping
      if (near && !twig && L > 1 && along > 0.28) {
        const p = curve(along), tq = curve(along + 0.03), tn = norm([tq[0] - p[0], 0, tq[2] - p[2]]);
        for (const side of [-1, 1]) {
          if (r() < 0.12) continue;
          const sa2 = side * (0.65 + r() * 0.3), dir = [tn[0] * Math.cos(sa2) - tn[2] * Math.sin(sa2), 0, tn[0] * Math.sin(sa2) + tn[2] * Math.cos(sa2)];
          const sl = ell * (0.6 + r() * 0.2);
          const side3 = (s) => [p[0] + dir[0] * sl * s, p[1] - 0.06 * ell * s * s + 0.02, p[2] + dir[2] * sl * s];
          spray(B, side3, 0, 1, w * 0.8, (r() - 0.5) * 0.4, shadeOf(0.62 + 0.3 * along), ph, outAt, 1);
        }
      }
    }
    if (twig || !near) return;
    // its lights: two or three along it, on top of the sprays (the long ones get one further in, for depth)
    for (const s of L > 2 ? [0.34, 0.6, 0.86] : L > 0.7 ? [0.5, 0.84] : [0.8]) {
      const p = curve(s + (r() - 0.5) * 0.08);
      bulbs.push([p[0], p[1] + 0.07, p[2], 0.045, WARM[Math.floor(r() * WARM.length)]]);
    }
    // a bauble hung under most of the longer ones, toward the tip
    if (L > 0.9 && r() < 0.62) {
      const rad = 0.085 + r() * 0.075, p = curve(0.62 + r() * 0.26);
      baubles.push([p[0] * 1.02, p[1] - 0.1 - rad, p[2] * 1.02, rad, BAUBLES[Math.floor(r() * BAUBLES.length)]]);
    }
  };
  while (y < TOP - 0.15) {
    const t = (y - Y0) / (TOP - Y0);
    const n = Math.max(3, Math.round(lerp(near ? 10 : 7, near ? 5 : 3, t)) + (r() < 0.3 ? 1 : 0));
    phase += 2.39996 + (r() - 0.5) * 0.5; // (the golden angle: no bough sits right over the one below)
    for (let j = 0; j < n; j++) {
      const a = phase + (j / n) * TAU + (r() - 0.5) * 0.5;
      let L = reach(y) * (0.82 + r() * 0.3);
      if (r() < 0.12) L *= 0.62; // (a short one here and there: a grown tree's gaps)
      bough(y + (r() - 0.5) * 0.12, a, L, t);
    }
    // short twigs between the whorls
    if (near && wi > 0)
      for (let j = 0; j < 4; j++) {
        const yy = y - gap * (0.35 + r() * 0.3);
        bough(yy, r() * TAU, reach(yy) * (0.4 + r() * 0.2), (yy - Y0) / (TOP - Y0), { twig: true });
      }
    y += gap * (0.8 + r() * 0.4);
    wi++;
  }
  // the leader: crossed upright sprays to the top
  const lead = (s) => [0, TOP - 0.35 + s * (H - TOP + 0.4), 0];
  for (let k = 0; k < (near ? 3 : 2); k++) {
    const a = (k / 3) * Math.PI;
    spray(B, lead, 0, 1, 0.42, 0, shadeOf(0.95), 0.5, () => [0, 1, 0], 1, [Math.cos(a), 0, Math.sin(a)]);
  }
  const geo = B.geometry();
  // what the plants' material reads per vertex: aSnowK (how much snow its spray can hold: the outer ones more, never the
  // bark or the core), and aLeaf.y (how near a light it is: the needles round the bulbs glow warm at night)
  const pos = geo.attributes.position, leaf = geo.attributes.aLeaf, snowK = new Float32Array(pos.count);
  const cell = 0.7, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (const b of bulbs) {
    const k = key(b[0], b[1], b[2]);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(b);
  }
  for (let i = 0; i < pos.count; i++) {
    if (leaf.getX(i) < 0.5) continue;
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    snowK[i] = 0.2 + 0.8 * smooth(0.3, 0.95, Math.hypot(x, z) / reach(y));
    let g = 0;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const b of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
            const d2 = (b[0] - x) ** 2 + (b[1] - y) ** 2 + (b[2] - z) ** 2;
            g += Math.exp(-d2 / 0.09);
          }
    leaf.setY(i, Math.min(1, g * 0.9));
  }
  geo.setAttribute("aSnowK", new THREE.Float32BufferAttribute(snowK, 1));
  return { geo, bulbs, baubles, star: [0, H + TOPPER.R * 0.42, 0] };
}

/**
 * The presents round the foot on a red skirt with a gold hem, merged into one geometry with its colours (model frame):
 * { geo, gifts: [[x, z, size, top]] } (each present's foot, its size and its top, for a collider you walk round or onto).
 */
export function pileModel(gift) {
  const parts = [], gifts = [];
  // the skirt: a scalloped disc round the trunk
  {
    const n = 48, inner = 0.3, out = 2.3, pos = [], nor = [], idx = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * TAU, ro = out * (1 + 0.06 * Math.cos(a * 8));
      pos.push(Math.cos(a) * inner, 0.03, Math.sin(a) * inner, Math.cos(a) * ro, 0.06, Math.sin(a) * ro);
      nor.push(0, 1, 0, 0, 1, 0);
      if (k < n) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    parts.push(paint(g.toNonIndexed(), "#8e1020"));
    const hem = new THREE.TorusGeometry(out, 0.06, 6, 64);
    hem.rotateX(Math.PI / 2);
    hem.translate(0, 0.06, 0);
    parts.push(paint(hem.toNonIndexed(), "#d4a63a"));
  }
  const r = rng(2512);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + r() * 0.4, d = 1.7 + r() * 1.5, size = 0.5 + r() * 0.45;
    const g = gift(i, size);
    g.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    g.rotation.y = r() * TAU;
    gifts.push([g.position.x, g.position.z, size, size * (i % 3 === 1 ? 1.27 : 0.82)]); // (gift(): a box 0.82 × its size tall)
    if (i % 3 === 1) {
      // a small one stacked on a big one
      const top = gift(i + 3, size * 0.55);
      top.position.set(0, size * 0.82, 0);
      top.rotation.y = 0.6;
      g.add(top);
    }
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!o.isMesh) return;
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      parts.push(paint(geo.index ? geo.toNonIndexed() : geo, `#${o.material.color.getHexString()}`));
    });
  }
  for (const p of parts) for (const k of Object.keys(p.attributes)) if (!["position", "normal", "color"].includes(k)) p.deleteAttribute(k);
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  geo.computeBoundingSphere();
  return { geo, gifts };
}

// the Send star on top (the model's own metres: × each tree's scale): R its points' reach, inner its arms' roots (× R),
// half its thickness at the faces, the badge's radius (× R: inside the arms' roots, so all of it is on the star)
export const TOPPER = { R: 0.8, inner: 0.5, half: 0.12, badge: 0.37 };
/**
 * The Send star: a fat five-pointed star with bevelled edges standing up (its middle at the origin), and its badges: a
 * disc on each face, just proud of it, the back one turned so the mark reads the right way round from behind.
 */
export function topperGeometry() {
  const { R, inner, half, badge } = TOPPER;
  const s = new THREE.Shape();
  for (let k = 0; k <= 10; k++) {
    const a = Math.PI / 2 + (k / 10) * TAU, rr = k % 2 ? R * inner : R;
    k ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const bevel = 0.06;
  const star = new THREE.ExtrudeGeometry(s, { depth: (half - bevel) * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.05, bevelSegments: 2, curveSegments: 1 });
  star.translate(0, 0, -(half - bevel));
  star.computeVertexNormals();
  const front = new THREE.CircleGeometry(R * badge, 40).translate(0, 0, half + 0.006);
  const back = new THREE.CircleGeometry(R * badge, 40).rotateY(Math.PI).translate(0, 0, -half - 0.006);
  return { star, logo: mergeGeometries([front, back], false) };
}
let badgeTex = null;
/** The badge: a gold rim round an ink disc with the Send mark (img/logo-mark-sm.png, as brand.js's stickers) on it. */
function badgeTexture() {
  if (badgeTex) return badgeTex;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  badgeTex = new THREE.CanvasTexture(c);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  badgeTex.anisotropy = 4;
  const paintBadge = (img) => {
    const rim = g.createRadialGradient(100, 90, 20, 128, 128, 128);
    rim.addColorStop(0, "#fff2b8");
    rim.addColorStop(0.6, "#e0ad2c");
    rim.addColorStop(1, "#8f5c12");
    g.fillStyle = rim;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = PAL.ink;
    g.beginPath();
    g.arc(128, 128, 104, 0, TAU);
    g.fill();
    if (img) g.drawImage(img, 36, 36, 184, 184);
    badgeTex.needsUpdate = true;
  };
  paintBadge(null);
  const img = new Image();
  img.onload = () => paintBadge(img);
  img.src = "/img/logo-mark-sm.png";
  return badgeTex;
}

/** A small outdoor sky to reflect in the baubles and the star: blue overhead, a pale horizon, warm lights round about. */
function reflections(renderer) {
  if (!renderer) return null;
  const sc = new THREE.Scene();
  const dome = new THREE.SphereGeometry(10, 24, 12), c = [], P = dome.attributes.position;
  const top = new THREE.Color("#5d7fc4"), hor = new THREE.Color("#f3e7d2"), low = new THREE.Color("#262838"), tmp = new THREE.Color();
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i) / 10;
    if (y >= 0) tmp.copy(hor).lerp(top, Math.pow(y, 0.6));
    else tmp.copy(hor).lerp(low, Math.min(1, -y * 3));
    c.push(tmp.r, tmp.g, tmp.b);
  }
  dome.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  sc.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const r = rng(77);
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.25 + r() * 0.3, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(i < 2 ? "#ffffff" : "#ffc878").multiplyScalar(i < 2 ? 8 : 3) }));
    const a = r() * TAU, el = i < 2 ? 0.9 : 0.05 + r() * 0.3;
    m.position.set(Math.cos(a) * Math.cos(el) * 9, Math.sin(el) * 9, Math.sin(a) * Math.cos(el) * 9);
    sc.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(sc, 0.02).texture;
  pm.dispose();
  sc.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()));
  return tex;
}

// --- the glow sprites: every bulb in one cloud of points, twinkling softly on the GPU ------------------------------------------
const GLOW_VERT = /* glsl */ `
attribute vec4 aGlow; // size (m), seed, its tree's slot (0: always on), the star's flag
attribute vec3 color;
uniform float uT, uNight, uScale, uVis[${FIR.slots + 1}];
varying vec3 vCol;
varying float vCore, vHalo;
${MOTION_GLSL}
${SEE_GLSL}
void main() {
  float on = uVis[int(aGlow.z + 0.5)];
  vec3 gp = position;
  if (uXmasAny > 0.5 && aGlow.z > 0.5) gp += xmasMove(aGlow.z, gp, 0.04); // (its tree's shake and parting)
  if (aGlow.z > 0.5 && xmasSeeAt(gp) > 0.6) on = 0.0; // (none in the see-through: no blaze on the lens)
  vec4 mv = modelViewMatrix * vec4(gp, 1.0);
  float s = aGlow.y;
  // a slow breath each, a few dimming for a moment now and then (old strings do)
  float tw = 0.82 + 0.18 * sin(uT * (0.55 + s * 1.3) + s * 60.0);
  tw *= 1.0 - 0.45 * smoothstep(0.93, 1.0, sin(uT * (0.21 + s * 0.17) + s * 23.0));
  float halo = mix(2.4, 7.0, uNight) * (aGlow.w > 0.5 ? 1.6 : 1.0);
  gl_PointSize = on > 0.5 ? clamp(aGlow.x * halo * uScale / max(0.5, -mv.z), 1.5, 160.0) : 0.0;
  gl_Position = on > 0.5 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  vCol = color * tw;
  vCore = aGlow.w > 0.5 ? 0.0 : 1.0 / halo; // (the star is its own bright core: only its halo, and that at night)
  vHalo = aGlow.w > 0.5 ? 1.5 * uNight * uNight : 0.3 + 0.7 * uNight;
}`;
const GLOW_FRAG = /* glsl */ `
varying vec3 vCol;
varying float vCore, vHalo;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = 1.0 - smoothstep(vCore * 0.55, vCore * 1.05, d);
  float halo = exp(-d * d * 5.5) * vHalo;
  gl_FragColor = vec4(vCol * (core * 2.4 + halo * 0.85), 1.0);
}`;

/**
 * The firs. createFirs({ meta, gift }): add() each tree, addBulbs() any other strings, finish(), update() every frame;
 * group (into the decorations), trees (each one's spot, size and state), stats().
 */
export function createFirs({ meta, gift, models = [firModel(2, 1225), firModel(1, 1225)] }) {
  const group = new THREE.Group();
  group.name = "xmas-firs";
  const trees = [];
  const extra = []; // the bridges' bulbs: [x, y, z, size, colour]
  const [nearM, farM] = models;
  const pile = pileModel(gift);
  const renderer = meta.engine?.renderer ?? null;
  const env = reflections(renderer);

  // each tree's motion (MOTION_GLSL): a 64 × 3 float texture, written where a tree is touched, uploaded once a frame if so
  const moData = new Float32Array(MO_W * 3 * 4);
  for (let s = 0; s < MO_W; s++) moData[s * 4 + 3] = -99; // (no shake yet)
  const mo = new THREE.DataTexture(moData, MO_W, 3, THREE.RGBAFormat, THREE.FloatType);
  mo.minFilter = mo.magFilter = THREE.NearestFilter;
  mo.needsUpdate = true;
  const motionU = { uXmasMo: { value: mo }, uXmasT: { value: 0 }, uXmasAny: { value: 0 } };
  let moDirty = false;
  const row = (slot, r, a, b, c, d) => {
    const o = (r * MO_W + slot) * 4;
    moData[o] = a;
    moData[o + 1] = b;
    moData[o + 2] = c;
    moData[o + 3] = d;
    moDirty = true;
  };
  // the boughs a tree's slot may part (the trunk stays put), and where you'd see through them (the shader's xmasSee)
  const FIR_PART = /* glsl */ `
vec3 xmasW = (instanceMatrix * vec4(transformed, 1.0)).xyz;
if (uXmasAny > 0.5) tDisp += xmasPart(aSlot, xmasW, smoothstep(0.35, 0.9, length(xmasW.xz - tRoot.xz) / tSc));`;
  const seeU = { value: new THREE.Vector4() }; // the body you're seeing through to (world), how much (0..1): SEE_GLSL

  // the needles: the plants' material (trees.js: wind, sunlight through them, snow on what faces up), the fir's spray as its
  // map; the snow only on the faces you see from above, held where each spray can hold it, as much as each tree has
  const T = window.metaTrees;
  let mat, depth;
  if (T?.materials) {
    ({ mat, depth } = T.materials(1));
    mat.map = depth.map = firTexture();
    const base = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      base.call(mat, sh, r);
      Object.assign(sh.uniforms, motionU, { uXmasSee: seeU });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>\nattribute float aSnowK;\nattribute float aSnowI;\nattribute float aSlot;\nvarying float vSnowK;\nvarying vec3 vXmasW;\n${MOTION_GLSL}`)
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSnowK = aSnowK * aSnowI;")
        .replace("vGhost = aVar.z;", `vGhost = aVar.z;\n${FIR_PART}\nvXmasW = (modelMatrix * vec4(xmasW + tDisp, 1.0)).xyz;`);
      // (the see-through: SEE_GLSL)
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\nvarying vec3 vXmasW;\n${SEE_GLSL}`,
        )
        // (clear through the middle, dithered at the edge: every layer of boughs the same pixels, so the way is open)
        .replace("if (vGhost > 0.01 && ", "float xmasSee = xmasSeeAt(vXmasW);\nif (xmasSee > 0.01 && fract(sin(dot(floor(gl_FragCoord.xy), vec2(41.3, 17.9))) * 24634.6) < xmasSee) discard;\nif (vGhost > 0.01 && ")
        .replace("uniform float uSnow;", "uniform float uSnow;\nvarying float vSnowK;")
        .replace(
          "uSnow * smoothstep(0.05, 0.55, upF) * (0.5 + 0.5 * vLeaf.x)",
          `uSnow * vSnowK * smoothstep(0.05, 0.55, upF) * xmasFace * (0.55 + 0.45 * smoothstep(0.2, 0.8, 0.5 + 0.3 * sin(vMapUv.x * 31.0 + vMapUv.y * 57.0) + 0.3 * sin(vMapUv.y * 113.0 - vMapUv.x * 13.0)))`,
        )
        .replace(
          "float upF = ",
          `vec3 xmasG = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          xmasG *= sign(dot(xmasG, vViewPosition));
          float xmasFace = smoothstep(-0.05, 0.35, dot(xmasG, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));
          float upF = `,
        )
        // the bulbs warm the needles round them at night (their own light, not the green glow of a blossom)
        .replace("totalEmissiveRadiance += diffuseColor.rgb * vLeaf.y * uNightGlow;", "totalEmissiveRadiance += (diffuseColor.rgb * 0.5 + vec3(0.07, 0.04, 0.012)) * vec3(1.0, 0.7, 0.4) * vLeaf.y * uNightGlow * 0.9;");
      if (!sh.fragmentShader.includes("xmasSeeAt(vXmasW)") || !sh.vertexShader.includes("xmasPart(aSlot")) console.warn("xmas firs: the plants' shader changed; no parting or see-through");
    };
    mat.customProgramCacheKey = () => "sendXmasFir2";
    mat.name = "XmasFir";
    // its shadow parts with it (its own program: the trees' shadow is shared with every other tree)
    const baseD = depth.onBeforeCompile;
    depth.onBeforeCompile = (sh, r) => {
      baseD.call(depth, sh, r);
      Object.assign(sh.uniforms, motionU);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\nattribute float aSlot;\n${MOTION_GLSL}`).replace("vGhost = aVar.z;", `vGhost = aVar.z;\n${FIR_PART}`);
    };
    depth.customProgramCacheKey = () => "sendXmasFirDepth1";
  } else {
    mat = new THREE.MeshLambertMaterial({ map: firTexture(), vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 });
    depth = null;
  }

  /** An instanced fir with the attributes the plants' shader reads (tint, shake, lean, snow, its tree's slot), room for every tree. */
  function firMesh(model, name) {
    const geo = model.geo, n = FIR.slots;
    geo.setAttribute("aTint", new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3));
    geo.setAttribute("aShake", new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSlot", new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    const vary = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) vary[i * 4 + 3] = (i * 0.618) % 1;
    geo.setAttribute("aVar", new THREE.InstancedBufferAttribute(vary, 4));
    geo.setAttribute("aSnowI", new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.name = name;
    m.count = 0;
    m.receiveShadow = true;
    if (depth) m.customDepthMaterial = depth;
    group.add(m);
    return m;
  }
  const nearMesh = firMesh(nearM, "xmas-fir");
  nearMesh.castShadow = true;
  const farMesh = firMesh(farM, "xmas-fir-far");

  const baubleMat = new THREE.MeshStandardMaterial({ color: "#ffffff", metalness: 0.7, roughness: 0.16, envMap: env, envMapIntensity: 1 });
  baubleMat.name = "XmasBauble";
  const nightU = { value: 0 };
  baubleMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, motionU, { uXmasNight: nightU, uXmasSee: seeU });
    // (each swings with its tree: its shake, the parting, a little more on its thread; moved in its own scale's units)
    // (and in the see-through, tucked away: no bauble filling the lens)
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\nattribute float aSlot;\n${MOTION_GLSL}\n${SEE_GLSL}`).replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      transformed *= 1.0 - smoothstep(0.4, 0.8, xmasSeeAt(instanceMatrix[3].xyz));
      if (uXmasAny > 0.5) transformed += xmasMove(aSlot, instanceMatrix[3].xyz, 0.14) / max(1e-4, length(instanceMatrix[0].xyz));`,
    );
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uXmasNight;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uXmasNight * 0.22;"); // (the lights round it)
  };
  baubleMat.customProgramCacheKey = () => "sendXmasBauble2";
  const perTree = nearM.baubles.length;
  const baubleGeo = new THREE.SphereGeometry(1, 12, 8);
  baubleGeo.setAttribute("aSlot", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, perTree * FIR.slots)), 1).setUsage(THREE.DynamicDrawUsage));
  const baubleMesh = new THREE.InstancedMesh(baubleGeo, baubleMat, Math.max(1, perTree * FIR.slots));
  baubleMesh.name = "xmas-baubles";
  baubleMesh.count = 0;
  group.add(baubleMesh);
  const pileMesh = new THREE.InstancedMesh(pile.geo, toy("#ffffff", { vertexColors: true, rough: 0.5, rim: "#ffffff", rimStrength: 0.12 }), FIR.slots);
  pileMesh.name = "xmas-presents";
  pileMesh.count = 0;
  pileMesh.castShadow = pileMesh.receiveShadow = true;
  group.add(pileMesh);
  // the Send star: gold, its badges the Send mark (the same on the near and the far trees: every tree up has one)
  const top = topperGeometry();
  const starMat = new THREE.MeshStandardMaterial({ color: "#ffcf4a", metalness: 0.85, roughness: 0.26, emissive: "#ffb02e", emissiveIntensity: 1.25, envMap: env });
  starMat.name = "XmasStar";
  const starMesh = new THREE.InstancedMesh(top.star, starMat, FIR.slots);
  starMesh.name = "xmas-stars";
  starMesh.count = 0;
  group.add(starMesh);
  const badgeMat = new THREE.MeshStandardMaterial({ map: badgeTexture(), emissiveMap: badgeTexture(), emissive: "#ffffff", emissiveIntensity: 0.2, metalness: 0.35, roughness: 0.3, envMap: env, polygonOffset: true, polygonOffsetFactor: -2 });
  // (new graphics: what they mirror is gone with the old, and drawn again)
  renderer?.domElement.addEventListener("webglcontextrestored", () => {
    const again = reflections(renderer);
    for (const m of [baubleMat, starMat, badgeMat]) (m.envMap = again), (m.needsUpdate = true);
  });
  badgeMat.name = "XmasStarBadge";
  const badgeMesh = new THREE.InstancedMesh(top.logo, badgeMat, FIR.slots);
  badgeMesh.name = "xmas-star-badges";
  badgeMesh.count = 0;
  group.add(badgeMesh);

  let glow = null, glowU = null, dirty = true, starsTurn = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color(), px = new THREE.Vector2();

  const api = {
    group,
    trees,
    FIR,
    /** A tree: (x, y, z) its foot, H its height (m), yaw its turn, snow how much lies on it (0..1). */
    add({ x, y, z, H: h, yaw = 0, snow = 0.4 }) {
      if (trees.length >= FIR.slots) return null;
      const k = h / H;
      const matrix = new THREE.Matrix4().compose(v.set(x, y, z), q.setFromEuler(e.set(0, yaw, 0)), sc.set(k, k, k));
      const tr = { x, y, z, H: h, k, yaw, snow, slot: trees.length + 1, state: meta.stream ? "off" : "full", matrix };
      // its baubles in the world (scaled with it)
      tr.baubles = nearM.baubles.map(([bx, by, bz, br, bc]) => {
        v.set(bx, by, bz).applyMatrix4(matrix);
        return { m: new THREE.Matrix4().compose(v.clone(), q.identity(), sc.set(br * k, br * k, br * k)), c: new THREE.Color(bc) };
      });
      // the presents' feet in the world: r round, top m tall (xmas.js stands a collider on each)
      tr.gifts = pile.gifts.map(([gx, gz, s, top]) => {
        v.set(gx, 0, gz).applyMatrix4(matrix);
        return { x: v.x, z: v.z, r: s * 0.55 * k, top: top * k };
      });
      // who's in its boughs (ids), its shake (as aShake: direction x, z, strength, start), the parting's spring and centre
      Object.assign(tr, { ins: new Set(), at: -9, sh: [1, 0, 0, -99], ni: -1, fi: -1, hold: 0, hx: 0, hy: 0, hz: 0, S: 0, V: 0, px: x, py: y, pz: z });
      row(tr.slot, 2, x, y, z, k);
      trees.push(tr);
      tr.stream = meta.stream?.add({
        id: `xmas-tree:${tr.slot}`,
        at: [x, z],
        r: reach(Y0) * k,
        y: y + h,
        near: FIR.near,
        far: FIR.far,
        lite: () => {}, // (the far fir is shared: nothing to build)
        show: (s) => {
          tr.state = s;
          dirty = true;
        },
      });
      tr.stream?.prebuild?.();
      return tr;
    },
    addBulbs(list) {
      extra.push(...list);
    },
    /** The glow sprites, once every tree is in. */
    finish() {
      const pts = [];
      for (const tr of trees) {
        for (const [bx, by, bz, bs, bc] of nearM.bulbs) {
          v.set(bx, by, bz).applyMatrix4(tr.matrix);
          pts.push([v.x, v.y, v.z, bs * tr.k, bc, tr.slot, 0]);
        }
        v.set(...nearM.star).applyMatrix4(tr.matrix);
        pts.push([v.x, v.y, v.z, TOPPER.R * 0.5 * tr.k, "#ffe39a", tr.slot, 1]);
      }
      for (const [x, y, z, s, c] of extra) pts.push([x, y, z, s, c, 0, 0]);
      const n = pts.length, P = new Float32Array(n * 3), Cc = new Float32Array(n * 3), G = new Float32Array(n * 4);
      const r = rng(31);
      pts.forEach(([x, y, z, s, c, slot, star], i) => {
        P.set([x, y, z], i * 3);
        col.set(c);
        Cc.set([col.r, col.g, col.b], i * 3);
        G.set([s, r(), slot, star], i * 4);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(Cc, 3));
      geo.setAttribute("aGlow", new THREE.BufferAttribute(G, 4));
      glowU = { uT: { value: 0 }, uNight: { value: 0 }, uScale: { value: 600 }, uVis: { value: new Array(FIR.slots + 1).fill(0) }, ...motionU, uXmasSee: seeU };
      glowU.uVis.value[0] = 1;
      glow = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: glowU, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.name = "xmas-lights";
      glow.frustumCulled = false;
      glow.renderOrder = 2;
      group.add(glow);
      dirty = true;
    },
    update(dt, t, reduced) {
      if (dirty) rebuild();
      const st = meta.daynight?.state, night = st ? st.night : 0.5;
      nightU.value = night;
      baubleMat.envMapIntensity = starMat.envMapIntensity = badgeMat.envMapIntensity = 0.3 + 0.8 * (1 - night);
      starMat.emissiveIntensity = 0.2 + 1.3 * night; // (by day it's gold in the sun; by night it shines, into the bloom)
      badgeMat.emissiveIntensity = 0.15 + 1.15 * night; // (the mark glows softly: under the bloom's threshold)
      if (glowU) {
        glowU.uT.value = reduced ? 0 : t;
        glowU.uNight.value = night;
        const cam = meta.camera;
        if (renderer && cam) glowU.uScale.value = renderer.getDrawingBufferSize(px).y / (2 * Math.tan((cam.fov * Math.PI) / 360));
      }
      // the stars turn slowly
      if (!reduced && starMesh.count) {
        starsTurn += dt * 0.35;
        let i = 0;
        for (const tr of trees) if (tr.state !== "off") starMatrix(tr), starMesh.setMatrixAt(i, m4), badgeMesh.setMatrixAt(i++, m4);
        starMesh.instanceMatrix.needsUpdate = badgeMesh.instanceMatrix.needsUpdate = true;
      }
      // who's in the boughs: they part, shake, rustle and drop snow; the boughs between the camera and you go see-through
      feel(Math.min(0.05, Math.max(0.001, dt)), t, reduced);
    },
    stats() {
      const by = { full: 0, lite: 0, off: 0 };
      for (const tr of trees) by[tr.state]++;
      return { trees: trees.length, ...by, near: nearMesh.count, far: farMesh.count, baubles: baubleMesh.count, bulbs: glow?.geometry.attributes.position.count ?? 0, triangles: { near: nearM.geo.index.count / 3, far: farM.geo.index.count / 3 }, ...touchStat, moving: motionU.uXmasAny.value, see: +seeU.value.w.toFixed(2) };
    },
    /** Is a body standing at (x, y, z) (its feet) in tree tr's boughs (`pad` m more)? (tests and the console) */
    inside: inBoughs,
    /** Tree tr's parting now: { S (the spring: 1 open, < 0 past rest), x, y, z (its centre), shaken (s ago) } (tests). */
    parting: (tr) => ({ S: +tr.S.toFixed(3), x: +tr.px.toFixed(2), y: +tr.py.toFixed(2), z: +tr.pz.toFixed(2), shaken: +(motionU.uXmasT.value - tr.at).toFixed(2) }),
  };

  // --- giving way: you and the others near you, in the near trees' boughs ------------------------------------------------
  const touchStat = { shakes: 0, puffs: 0, parting: 0 };
  const phone = lightChip();
  const others = new Map(); // entity → { x, y, z, vx, vy, vz, id }
  let nextId = 1, busy = -9, fNow = 0, fDt = 0, fReduced = false, fp = null;
  /** Sets tr shaking from direction (dx, dz), strength k (0..1): trees.js's shake, its rustle, and snow knocked off. */
  function shake(tr, x, y, z, dx, dz, k, mine) {
    const l = Math.hypot(dx, dz), ux = l > 1e-3 ? dx / l : 1, uz = l > 1e-3 ? dz / l : 0;
    const sh = tr.sh;
    sh[0] = ux;
    sh[1] = uz;
    sh[2] = Math.min(1.2, k) * PART.shake;
    sh[3] = fNow;
    row(tr.slot, 0, sh[0], sh[1], sh[2], sh[3]);
    // (the fir's own sway: the plants' shader reads its aShake)
    const m = tr.ni >= 0 ? nearMesh : tr.fi >= 0 ? farMesh : null;
    if (m) m.geometry.attributes.aShake.setXYZW(tr.ni >= 0 ? tr.ni : tr.fi, sh[0], sh[1], sh[2], sh[3]).needsUpdate = true;
    tr.at = fNow;
    busy = fNow + 4;
    touchStat.shakes++;
    if (!fReduced && tr.snow > 0 && meta.fx?.snowPuff) {
      const n = Math.max(1, Math.round((2 + k * 6) * tr.snow * (phone ? 0.6 : 1)));
      meta.fx.snowPuff(x, y + PART.body * 0.55, z, ux * k, uz * k, n);
      touchStat.puffs += n;
    }
    // yours centred; another's from where it went in (3D sound), out to 30 m
    const dist = Math.hypot(x - meta.player.pos.x, z - meta.player.pos.z);
    if (mine) Chip.play("rustle", { k: Math.min(1, k), gain: 1 });
    else if (dist < 30) Chip.play("rustle", { k: Math.min(1, k), gain: 1, at: { x, y: y + 1, z }, ref: 3, range: 30, id: "tree", tap: false });
  }
  /** A body at (x, y, z) (its feet) moving at (vx, vy, vz): the near trees it's in give way. */
  function touch(x, y, z, vx, vy, vz, mine, id) {
    for (const tr of trees) {
      if (tr.state !== "full") continue;
      const was = tr.ins.has(id);
      if (!inBoughs(tr, x, y, z, 0.35)) {
        if (was) tr.ins.delete(id);
        continue;
      }
      // the parting follows the one in it (you first)
      if (!tr.hold || mine) (tr.hold = id), (tr.hx = x), (tr.hy = y + PART.body * 0.5), (tr.hz = z);
      // a shake as it goes in, and again every half second while it pushes through (not more than 5 a second, however many)
      const sp = Math.hypot(vx, vy, vz);
      tr.ins.add(id);
      if ((was && !(sp > 1.4 && fNow - tr.at > 0.45)) || fNow - tr.at < 0.2) continue;
      shake(tr, x, y, z, vx || tr.x - x, vz || tr.z - z, 0.3 + Math.min(0.9, sp / 9), mine);
    }
  }
  // the others near you, their speed from how far they moved (no allocation: one function, fixed fields)
  function other(e) {
    const q = e.root.position;
    if ((q.x - fp.x) ** 2 + (q.z - fp.z) ** 2 > 50 * 50) return;
    let s = others.get(e);
    if (!s) others.set(e, (s = { x: q.x, y: q.y, z: q.z, vx: 0, vy: 0, vz: 0, id: (nextId = (nextId % 1e6) + 1) + 1 }));
    const k = Math.min(1, fDt * 10), idt = 1 / fDt;
    s.vx += ((q.x - s.x) * idt - s.vx) * k;
    s.vy += ((q.y - s.y) * idt - s.vy) * k;
    s.vz += ((q.z - s.z) * idt - s.vz) * k;
    s.x = q.x;
    s.y = q.y;
    s.z = q.z;
    touch(q.x, q.y, q.z, s.vx, s.vy, s.vz, false, s.id);
  }
  function feel(dt, now, reduced) {
    fNow = now;
    fDt = dt;
    fReduced = reduced;
    motionU.uXmasT.value = now;
    const pl = meta.player, p = pl?.pos;
    if (!p) return;
    fp = p;
    for (const tr of trees) {
      tr.hold = 0;
      if (tr.state !== "full" && tr.ins.size) tr.ins.clear();
    }
    if (!pl.state?.swim) touch(p.x, p.y, p.z, pl.vel?.x ?? 0, pl.vel?.y ?? 0, pl.vel?.z ?? 0, true, 1);
    meta.entities?.each?.(other);
    if (others.size > 64) for (const e of others.keys()) if (!e.root.parent) others.delete(e);
    // the parting: each tree's spring pulls its boughs aside while someone's in it and lets them go (past rest and back)
    let parting = 0;
    for (const tr of trees) {
      if (!tr.hold && tr.S === 0 && tr.V === 0) continue;
      if (tr.hold) {
        const f = tr.S < 0.05 ? 1 : Math.min(1, dt * 14); // (it opens where you went in, then follows you)
        tr.px += (tr.hx - tr.px) * f;
        tr.py += (tr.hy - tr.py) * f;
        tr.pz += (tr.hz - tr.pz) * f;
      }
      partSpring(tr, tr.hold ? 1 : 0, dt, reduced);
      row(tr.slot, 1, tr.px, tr.py, tr.pz, tr.S);
      parting++;
    }
    touchStat.parting = parting;
    motionU.uXmasAny.value = parting || now < busy ? 1 : 0;
    if (moDirty) (mo.needsUpdate = true), (moDirty = false);
    // in a fir, or a fir's boughs anywhere on the line from the camera to you (it trails you in and out): the boughs
    // between the camera and you go see-through, easing in and out (not from a seat: that view isn't yours to see yourself in)
    let want = 0;
    const cam = meta.camera?.position;
    if (!meta.cam?.state?.seat)
      for (const tr of trees) {
        if (tr.state !== "full" || want) continue;
        if (inBoughs(tr, p.x, p.y, p.z, 0.6)) want = 1;
        else if (cam)
          for (let i = 0; i < 4 && !want; i++) {
            const k = i / 4;
            if (inBoughs(tr, cam.x + (p.x - cam.x) * k, cam.y + (p.y + PART.body * 0.5 - cam.y) * k - PART.body * 0.5, cam.z + (p.z - cam.z) * k, 0.5)) want = 1;
          }
      }
    const sv = seeU.value;
    sv.w += (want - sv.w) * (reduced ? 1 : Math.min(1, dt * (want ? 6 : 3)));
    if (sv.w < 0.01) sv.w = 0;
    sv.set(p.x, p.y + PART.body * 0.55, p.z, sv.w);
  }

  function starMatrix(tr) {
    v.set(...nearM.star).applyMatrix4(tr.matrix);
    return m4.compose(v, q.setFromEuler(e.set(0, tr.yaw + starsTurn, 0)), sc.set(tr.k, tr.k, tr.k));
  }
  /** The instance lists from the trees' states: near firs, far firs, the near ones' baubles and presents, every star. */
  function rebuild() {
    dirty = false;
    let nN = 0, nF = 0, nB = 0, nS = 0;
    const N = nearMesh.geometry.attributes, F = farMesh.geometry.attributes, bSlot = baubleMesh.geometry.attributes.aSlot;
    for (const tr of trees) {
      if (glowU) glowU.uVis.value[tr.slot] = tr.state === "off" ? 0 : 1;
      const sh = tr.sh;
      tr.ni = tr.fi = -1;
      if (tr.state === "full") {
        nearMesh.setMatrixAt(nN, tr.matrix);
        pileMesh.setMatrixAt(nN, tr.matrix);
        N.aSlot.setX(nN, tr.slot);
        N.aShake.setXYZW(nN, sh[0], sh[1], sh[2], sh[3]);
        N.aSnowI.setX((tr.ni = nN++), tr.snow);
        for (const b of tr.baubles) bSlot.setX(nB, tr.slot), baubleMesh.setMatrixAt(nB, b.m), baubleMesh.setColorAt(nB++, b.c);
      } else if (tr.state === "lite") {
        farMesh.setMatrixAt(nF, tr.matrix);
        F.aSlot.setX(nF, tr.slot);
        F.aShake.setXYZW(nF, sh[0], sh[1], sh[2], sh[3]);
        F.aSnowI.setX((tr.fi = nF++), tr.snow);
      }
      if (tr.state !== "off") starMatrix(tr), starMesh.setMatrixAt(nS, m4), badgeMesh.setMatrixAt(nS++, m4);
    }
    for (const A of [N.aSnowI, F.aSnowI, N.aSlot, F.aSlot, N.aShake, F.aShake, bSlot]) A.needsUpdate = true;
    for (const [m, n] of [[nearMesh, nN], [farMesh, nF], [pileMesh, nN], [baubleMesh, nB], [starMesh, nS], [badgeMesh, nS]]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.visible = n > 0;
      if (n) m.computeBoundingSphere();
    }
  }
  return api;
}
