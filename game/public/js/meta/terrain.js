// The ranges' shape round the world, as pure maths (no three.js, no DOM): the value noise with derivatives, the
// ridged and eroded fields, the three layers and their heights. mountains.js draws them; the ski resort
// (ski/resort.js) carves its slopes into them, and the server (game/meta/ski.mjs) reads the same ground.
import { COMPASS } from "./sun.js";
import { smooth } from "../helpers.js";
export { smooth };

// --- noise: value noise with analytic derivatives (quintic), hashed on integer lattice points -------------
function hash2(i, j, s) {
  let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const nd = [0, 0, 0];
/** Value noise at (x, z) in 0..1 with its gradient: writes [v, dv/dx, dv/dz] to nd. */
export function noised(x, z, s) {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const dux = 30 * fx * fx * (fx * (fx - 2) + 1), duz = 30 * fz * fz * (fz * (fz - 2) + 1);
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  const k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  nd[0] = a + k1 * ux + k2 * uz + k4 * ux * uz;
  nd[1] = dux * (k1 + k4 * uz);
  nd[2] = duz * (k2 + k4 * ux);
  return nd;
}
/** The same value noise without its gradient (most askers want the height alone): noised(x, z, s)[0]. */
export function noiseAt(x, z, s) {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
// a rotation between octaves (no grid-aligned artefacts)
const RC = Math.cos(0.6), RS = Math.sin(0.6);
/** Ridged multifractal: sharp crests (0..~1). */
export function ridged(x, z, s, oct = 5) {
  let sum = 0, amp = 0.55, w = 1, px = x, pz = z;
  for (let o = 0; o < oct; o++) {
    let n = 1 - Math.abs(noiseAt(px, pz, s + o) * 2 - 1);
    n *= n;
    n *= w;
    w = Math.min(1, n * 1.8);
    sum += n * amp;
    amp *= 0.5;
    const nx = (px * RC - pz * RS) * 2.03, nz = (px * RS + pz * RC) * 2.03;
    px = nx;
    pz = nz;
  }
  return sum;
}
/** Erosion fBm (Quilez): octaves damped where the slope so far is steep, so flanks smooth out and gullies run down them. */
export function eroded(x, z, s, oct = 6) {
  let a = 0, b = 0.5, dx = 0, dz = 0, px = x, pz = z, f = 1;
  for (let o = 0; o < oct; o++) {
    const n = noised(px, pz, s + 31 + o);
    dx += n[1] * f;
    dz += n[2] * f;
    a += (b * n[0]) / (1 + dx * dx + dz * dz);
    b *= 0.5;
    f *= 2;
    const nx = (px * RC - pz * RS) * 2, nz = (px * RS + pz * RC) * 2;
    px = nx;
    pz = nz;
  }
  return a;
}

// How much bigger the mountains stand than they were first laid out (ski/resort.js grows its areas by the same): every
// radius out past the shore (`SHORE`) and every height, GROW×. The biggest mountains in the world.
export const GROW = 3;
export const SHORE = 640;
const out = (r) => SHORE + (r - SHORE) * GROW;

// the layers: radii (m from the centre), the tallest peak, the snowline (fraction of it), how much haze. They overlap
// (one ring of mountains from the shore to the border, no sea between them); past the border a sea of clouds, and out
// of it the giants: a far ring of peaks two and a half kilometres high that nobody reaches (the backdrop to it all).
export const LAYERS = [
  { id: "near", R0: SHORE, R1: out(1080), H: 130 * GROW, snow: 0.66, haze: 0.1, cols: 720, rows: 56, seed: 11, freq: 1 / 560 },
  { id: "main", R0: out(960), R1: out(1600), H: 250 * GROW, snow: 0.55, haze: 0.24, cols: 960, rows: 52, seed: 23, freq: 1 / 800 },
  { id: "giants", R0: out(1660), R1: out(2600), H: 3200, snow: 0.38, haze: 0.5, cols: 720, rows: 36, seed: 37, freq: 1 / 1500, far: true },
];
/**
 * The ring of mountains is the world's edge: `border` m from the centre nobody goes past (player.js, ski/index.js,
 * jetski.js, game/meta/world.mjs), standing on its rim; the clouds lie at `clouds` m past it (mountains.js). Inside the
 * border the ranges stay under `cap` (edge.js EDGE.top stands over them all: a flyer up there can't hit one).
 */
export const RING = { border: out(1450), clouds: 28, cap: 790 };
/** Keep (x, z) of `p` inside the border round (cx, cz), and take any outward part off velocity `v` (no bounce). True when it did. */
export function clampToRing(p, v, cx, cz) {
  const ox = p.x - cx, oz = p.z - cz, r2 = ox * ox + oz * oz, B = RING.border;
  if (r2 <= B * B) return false;
  const r = Math.sqrt(r2), ux = ox / r, uz = oz / r;
  p.x = cx + ux * B;
  p.z = cz + uz * B;
  if (v) {
    const out = v.x * ux + v.z * uz;
    if (out > 0) (v.x -= out * ux), (v.z -= out * uz);
  }
  return true;
}
/** The ring's floor at radius r: risen from the shore, a valley between the ranges, a rim at the border, then the clouds. */
function ringFloor(r, pass, x, z) {
  const rise = 24 * GROW * smooth(out(690), out(800), r), rim = 38 * GROW * smooth(out(1280), out(1440), r), gone = 1 - smooth(out(1475), out(1560), r);
  if (gone <= 0 || rise <= 0) return -Infinity;
  const n = noiseAt(x / 270, z / 270, 71) - 0.5;
  return (rise + rim + 30 * n) * gone * (0.5 + 0.5 * pass);
}
export const WEST = Math.atan2(COMPASS.W[1], COMPASS.W[0]); // the sunset's bearing (x, z)
export const BASE = -48; // the front and back edges sink under the sea

/**
 * Sendy Beach: one sandy beach round the foot of the whole ring, its waterline a perfect circle `r` m from the islands'
 * centre (outside the Send Sky Circuit's outer barrier at 605 m, in front of every plaza). From the water's edge the sand
 * rises 1 in `run` to `top` m and lies level from there (filling any cove behind it) until the mountains rise out of it;
 * under the water it shelves 1 in `shelfRun` for `shelf` m (wading, then swimming), then drops away over `drop` m. Near
 * the water the mountains' feet are cut under the sand (all of them to `cut[0]` m in, none past `cut[1]`), and the sand
 * meets them in a `fillet` m round. `sand`: how far a mountain stands over the sand before it isn't sand any more (the
 * colour, and no skis); `reach`: m in from the water past which nothing is beach. `water` is the sea's rest level
 * (waves.js WATER_Y: a test holds them together).
 */
export const BEACH = { r: 618, water: -2.2, run: 16, top: 0.6, shelf: 45, shelfRun: 14, drop: 25, cut: [10, 34], fillet: 2, sand: [1.5, 4], reach: [180, 260] };
/** The sand's own height at radius r (the beach's profile, under the water too). */
export function beachAt(r) {
  const B = BEACH, e = r - B.r;
  if (e >= 0) return Math.min(B.water + e / B.run, B.top);
  if (e >= -B.shelf) return B.water + e / B.shelfRun;
  return Math.max(BASE, B.water - B.shelf / B.shelfRun + (e + B.shelf));
}
/** A smooth max (a round of `k` m where a and b meet). */
const smax = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};
/** The ground h at radius r with the beach laid on it: every height of the ring goes through this (ski/resort.js). */
export function shoreWith(r, h) {
  const B = BEACH, s = beachAt(r);
  if (r < B.r) {
    // under the water: the sand's shelf, falling away past it to the seabed (never over the sand's line)
    const lo = Math.min(h, s), k = smooth(B.r - B.shelf - B.drop, B.r - B.shelf, r);
    return lo + (s - lo) * k;
  }
  if (r > B.r + B.reach[1]) return h;
  // on land: the mountains' feet cut under the sand by the water (so its edge is the circle), then the sand fills under them
  const c = 1 - smooth(B.r + B.cut[0], B.r + B.cut[1], r);
  const m = c > 0 ? h + (Math.min(h, s - B.fillet) - h) * c : h;
  return smax(m, s, B.fillet);
}
/**
 * The sand's colour in GLSL (mountains.js's field and ski/scene.js's snow paint it where their aSand is): dry and pale up
 * the beach, darker and wet at the water's edge, sea-tinted under the water, rippled; needs the shader's own vn() noise.
 */
export const SAND_GLSL = /* glsl */ `
  vec3 beachSand(vec3 w) {
    float n = vn(w.xz * 0.55) * 0.6 + vn(w.xz * 2.3) * 0.4;
    vec3 c = mix(vec3(0.84, 0.72, 0.5), vec3(0.95, 0.86, 0.66), n);
    c = mix(vec3(0.66, 0.53, 0.35), c, smoothstep(${(BEACH.water + 0.12).toFixed(2)}, ${(BEACH.water + 0.9).toFixed(2)}, w.y));
    c *= 0.95 + 0.05 * sin(dot(w.xz, vec2(0.83, 0.56)) * 2.6 + n * 4.0); // (ripples)
    return mix(c, vec3(0.28, 0.42, 0.44), smoothstep(${(BEACH.water - 0.3).toFixed(2)}, ${(BEACH.water - 6).toFixed(2)}, w.y));
  }`;
/** How much the ground h (already through shoreWith) at radius r is the beach's sand: 1 on it, 0 off it. */
export function sandOf(r, h) {
  const B = BEACH;
  if (r > B.r + B.reach[1]) return 0;
  return (1 - smooth(B.sand[0], B.sand[1], h - beachAt(r))) * (1 - smooth(B.r + B.reach[0], B.r + B.reach[1], r));
}

/** The height of `layer` at world (x, z) relative to the centre (pure: the mesh's vertices and the tests use it). */
export function layerHeight(L, x, z, cx = 0, cz = 0, floorAt = null) {
  const dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz);
  const t = (r - L.R0) / (L.R1 - L.R0);
  if (t <= 0 || t >= 1) return BASE;
  // the west pass: lower round the sunset (±40°), lowest in the middle, never quite flat
  let da = Math.atan2(dz, dx) - WEST;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  const pass = 1 - 0.72 * Math.exp(-Math.pow(da / 0.5, 2));
  const k = L.freq;
  const px = x * k, pz = z * k;
  // where the big peaks stand (a slow massif field), the crests, the eroded flanks
  const massif = smooth(0.15, 0.85, noiseAt(px * 0.35 + 17.3, pz * 0.35 - 4.1, L.seed + 90));
  const crest = ridged(px, pz, L.seed);
  const flank = eroded(px * 1.7 + 3.1, pz * 1.7 - 7.7, L.seed);
  const env = smooth(0, 0.3, t) * (1 - smooth(0.72, 1, t));
  let h = L.H * env * pass * (0.22 + 0.78 * massif) * Math.pow(Math.max(0, 0.78 * crest + 0.42 * flank), 1.18);
  h = BASE + (h - BASE) * smooth(0, 0.16, t) * (1 - smooth(0.9, 1, t));
  h = Math.max(h, ringFloor(r, pass, x, z));
  // inside the border the tops ease under the ring's cap (flyers over the edge fly above them all); the giants past it
  // stand as tall as they are
  if (!L.far) {
    const cap = RING.cap * smooth(0, 120, RING.border + 120 - r) + 1e5 * (1 - smooth(0, 120, RING.border + 120 - r));
    if (h > cap - 60) h = cap - 60 + 60 * Math.tanh((h - (cap - 60)) / 60);
  }
  // never into the airspace (a flyer's slanted floor out here): the tops ease under it
  if (floorAt) {
    const cap = floorAt(x, z) - 12;
    if (h > cap - 30) h = cap - 30 + 30 * Math.tanh((h - (cap - 30)) / 30);
  }
  return h;
}

const TAU = Math.PI * 2;
// the meshes' detail by quality tier (fewer columns and rows on lower tiers: mountains.js rebuilds on a change)
const TIER_RES = { 3: 1, 2: 0.62, 1: 0.38 };
/** A layer's mesh size at a quality tier: { cols, rows }. */
export function layerGrid(L, tier) {
  const k = TIER_RES[tier] ?? 1;
  return { cols: Math.round((L.cols * k) / 8) * 8, rows: Math.max(8, Math.round(L.rows * (0.5 + 0.5 * k))) };
}
/** A layer's polar mesh (mountains.js): row r's radius, the rows bunched toward the front edge. */
export const rowRadius = (L, r, rows) => L.R0 + (L.R1 - L.R0) * Math.pow(r / rows, 1.25);
/**
 * The height a layer's mesh draws at (x, z) (its triangles, not its maths: the two part by metres where the mesh is
 * coarser than the noise), from its vertex heights H (index c * (rows + 1) + r); null off the layer.
 */
export function polarAt(L, cols, rows, H, x, z, cx = 0, cz = 0) {
  return polarWith(L, cols, rows, (c, r) => H[c * (rows + 1) + r], x, z, cx, cz);
}
/** polarAt with its vertex heights from vertexAt(c, r, x, z) (the vertex's column, row and place), not a table. */
export function polarWith(L, cols, rows, vertexAt, x, z, cx = 0, cz = 0) {
  const dx = x - cx, dz = z - cz, R = Math.hypot(dx, dz);
  if (R <= L.R0 || R >= L.R1) return null;
  let ang = Math.atan2(dz, dx);
  if (ang < 0) ang += TAU;
  const c = Math.min(cols - 1, Math.floor((ang / TAU) * cols));
  const r = Math.min(rows - 1, Math.floor(Math.pow((R - L.R0) / (L.R1 - L.R0), 0.8) * rows));
  const a0 = (c / cols) * TAU, a1 = ((c + 1) / cols) * TAU, r0 = rowRadius(L, r, rows), r1 = rowRadius(L, r + 1, rows);
  const c1 = (c + 1) % cols;
  // the cell's corners (c, r) (c+1, r) (c, r+1) (c+1, r+1); its triangles split on the (c+1, r)–(c, r+1) diagonal
  const X = [cx + Math.cos(a0) * r0, cx + Math.cos(a1) * r0, cx + Math.cos(a0) * r1, cx + Math.cos(a1) * r1];
  const Z = [cz + Math.sin(a0) * r0, cz + Math.sin(a1) * r0, cz + Math.sin(a0) * r1, cz + Math.sin(a1) * r1];
  const Hc = [vertexAt(c, r, X[0], Z[0]), vertexAt(c1, r, X[1], Z[1]), vertexAt(c, r + 1, X[2], Z[2]), vertexAt(c1, r + 1, X[3], Z[3])];
  let best = -Infinity, h = 0;
  for (const [i, j, k] of [[0, 2, 1], [1, 2, 3]]) {
    const den = (Z[j] - Z[k]) * (X[i] - X[k]) + (X[k] - X[j]) * (Z[i] - Z[k]);
    const w1 = ((Z[j] - Z[k]) * (x - X[k]) + (X[k] - X[j]) * (z - Z[k])) / den;
    const w2 = ((Z[k] - Z[i]) * (x - X[k]) + (X[i] - X[k]) * (z - Z[k])) / den;
    const w3 = 1 - w1 - w2, m = Math.min(w1, w2, w3);
    if (m > best) (best = m), (h = w1 * Hc[i] + w2 * Hc[j] + w3 * Hc[k]);
  }
  return h;
}
