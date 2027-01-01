// The dice every ground and wall is drawn with (land.js DICE), thrown beforehand. To throw them for every dot of a picture
// is most of what a headset's own chip has to do in a wide land: thirty throws a dot, and as many looks into photos. Here
// they lie in one small picture that repeats, four noises in it, each of two or three sizes. One look gives what ten
// throws gave, and from far off its own small copies fade each size before it would shimmer.
//
//   thrown()          the picture, made once for the page: vec4 n = texture2D(uNz, p / m): p in meters, m how wide it lies
//   MIX               what's in it: [cells across it, how much] of each of its four
//   dull(id)          GLSL: what a photo is multiplied by for its grain alone (its mean is 1), or null for one not measured
//   NEAR              GLSL: nearBy(photo, p, that, how much): a photo's grain, and none looked up where you'd not see it
// For grounds and walls built with `lite` (vr/see.js standalone(): a headset with a chip of its own).
import * as THREE from "three";

export const MIX = {
  r: [[8, 0.5], [32, 0.3], [128, 0.2]], // broad, with two finer in it: 730 m wide it's 91, 23 and 5.7 m
  g: [[21, 0.6], [70, 0.4]],
  b: [[36, 0.55], [74, 0.45]],
  a: [[58, 1]], // one size alone: the strongest of them
};
export const SIDE = 512;

/** One noise that repeats: n cells across, added to `out` (every 4th of it from `at` on) k times. */
function lay(out, at, n, k, rnd) {
  const cells = Float32Array.from({ length: n * n }, rnd), i0 = new Uint16Array(SIDE), i1 = new Uint16Array(SIDE), f = new Float32Array(SIDE), row = new Float32Array(n);
  for (let x = 0; x < SIDE; x++) {
    const u = ((x + 0.5) / SIDE) * n, t = u - Math.floor(u);
    (i0[x] = Math.floor(u) % n), (i1[x] = (Math.floor(u) + 1) % n), (f[x] = t * t * (3 - 2 * t));
  }
  for (let y = 0; y < SIDE; y++) {
    const a = i0[y] * n, b = i1[y] * n, g = f[y];
    for (let c = 0; c < n; c++) row[c] = cells[a + c] + (cells[b + c] - cells[a + c]) * g;
    for (let x = 0, o = y * SIDE * 4 + at; x < SIDE; x++, o += 4) out[o] += k * (row[i0[x]] + (row[i1[x]] - row[i0[x]]) * f[x]);
  }
}
/** The picture's bytes: the same ones everywhere. */
export function throwAll() {
  let s = 0x5e4d1e55;
  const rnd = () => ((s = (s + 0x6d2b79f5) | 0), (t) => ((t = Math.imul(t ^ (t >>> 15), 1 | t)), (t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t), ((t ^ (t >>> 14)) >>> 0) / 4294967296))(s);
  const sum = new Float32Array(SIDE * SIDE * 4);
  Object.values(MIX).forEach((sizes, at) => sizes.forEach(([n, k]) => lay(sum, at, n, k, rnd)));
  return Uint8Array.from(sum, (v) => Math.round(v * 255));
}
let one = null;
export function thrown() {
  if (one) return one;
  one = new THREE.DataTexture(throwAll(), SIDE, SIDE, THREE.RGBAFormat, THREE.UnsignedByteType);
  (one.wrapS = one.wrapT = THREE.RepeatWrapping), (one.magFilter = THREE.LinearFilter), (one.minFilter = THREE.LinearMipmapLinearFilter);
  (one.generateMipmaps = true), (one.needsUpdate = true), (one.name = "thrown");
  return one;
}

// each photo's mean color, in plain light (measured from the files: img/arena/*_c.jpg)
const MEAN = {
  Asphalt031: [0.1932, 0.1932, 0.1932], Bricks084: [0.4317, 0.3794, 0.2297], Bricks105: [0.4892, 0.299, 0.1504], Bricks112B: [0.276, 0.1743, 0.0763], Carpet016: [0.5043, 0.4348, 0.2976],
  Concrete034: [0.4822, 0.4822, 0.4822], Grass004: [0.1255, 0.158, 0.0348], Gravel043: [0.1548, 0.1551, 0.1451], Ground054: [0.3337, 0.2573, 0.1577], Ground093C: [0.6016, 0.48, 0.2948],
  Marble012: [0.4227, 0.4234, 0.4751], Metal027: [0.0275, 0.0264, 0.0358], Metal053B: [0.4979, 0.4757, 0.4625], MetalPlates008: [0.2612, 0.2704, 0.2886], PavingStones150: [0.208, 0.1695, 0.115],
  Planks037A: [0.083, 0.0487, 0.0286], Plaster002: [0.697, 0.6684, 0.6473], Rock064: [0.1879, 0.1618, 0.0751], RoofingTiles013A: [0.0317, 0.0305, 0.0365], Snow014: [0.4253, 0.4562, 0.533],
  Tiles107: [0.9426, 0.9406, 0.9395], Wood099: [0.276, 0.1646, 0.089], WoodFloor064: [0.153, 0.0568, 0.0077],
};
export const dull = (id) => (MEAN[id] ? `vec3(${MEAN[id].map((v) => (1 / Math.max(v, 0.03)).toFixed(4)).join(", ")})` : null);
export const NEAR = /* glsl */ `
vec3 nearBy(sampler2D s, vec2 p, vec3 m, float k) { if (k < 0.004) return vec3(1.0); return mix(vec3(1.0), texture2D(s, p).rgb * m, k); }`;
