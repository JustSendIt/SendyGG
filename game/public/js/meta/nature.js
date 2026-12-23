// Rocks and cactuses as real as the trees (the owner, 2026-12-06: "make all the plants like cactuses and natural forms
// like rocks etc more realistic to match the realism of the other natural elements in the world"). Built here from
// noise, the way trees.js builds its trees, for props.js's islands and districts and a World Kit world's nature; the
// Sendlands' kit (realm/citadel/kit.js) takes the same shapes with their colours baked in (bakedNature).
//
//   Rocks     four forms in one geometry: a weathered boulder, a layered slab, a fractured outcrop and a cluster of
//             pebbles. Each is a sphere pushed about by layered noise (smooth normals over about 900 faces, so no
//             facets), its foot flattened and sunk into the ground, with ambient occlusion baked into the vertex colours
//             (darker low down and in hollows). The shader lays its colour in strata, breaks it with grain, bumps the
//             normal with the same grain and grows moss or lichen on the north side and on ledges, or streaks it with
//             desert varnish, as the biome has it (ROCK_LOOK).
//   Cactuses  four forms: two saguaros (a ribbed trunk, corky at its foot, arms that branch out and curve up), a prickly
//             pear (a stack of pads) and a barrel. Each areole and its spines is drawn in the shader along the ribs'
//             crests (dotted over the pads), fading to the pale haze they make from afar. Some are in flower (the
//             saguaro's crown, the pads' rims, the barrel's ring), some in fruit, and each leans a little (a barrel to
//             the south, as they do).
//
// One instanced mesh draws every form: an instance's colour carries its form (r), its flowers and fruit (g) and its
// shade (b), and the vertex shader folds away any vertex of another form, so there are no more draw calls than one shape
// had. Forms are chosen from where each one stands (formAt, a hash of the spot: nothing is drawn from props.js's stream,
// so every spot and everything placed after it stays where it was), and each one's collider is its own form's.
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { mix3 } from "../helpers.js";

const TAU = Math.PI * 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// --- noise: seeded value noise in 3D (quintic eased) and its octaves; the same on every machine ----------------------------
function hash3(x, y, z, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(s | 0, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** Value noise in [-1, 1]. */
export function noise3(x, y, z, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = ease(x - xi), fy = ease(y - yi), fz = ease(z - zi);
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k, s);
  const l = (a, b, t) => a + (b - a) * t;
  const lo = l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy);
  const hi = l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy);
  return l(lo, hi, fz) * 2 - 1;
}
/** Octaves of noise3, about [-1, 1]. */
export function fbm(x, y, z, s = 0, oct = 4) {
  let a = 0, f = 1, w = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    a += w * noise3(x * f, y * f, z * f, s + i * 17);
    n += w;
    f *= 2.03;
    w *= 0.5;
  }
  return a / n;
}
/** A number in [0, 1) from a spot (x, z) and a salt, the same on every machine (nothing drawn from a stream). */
export const h01 = (x, z, s = 0) => hash3(Math.round(x * 100), Math.round(z * 100), s, 911);
/** A seeded stream in [0, 1). */
function stream(seed) {
  let i = 0;
  return () => hash3(seed, i++, 7, 1301);
}

// --- a geometry under construction: indexed, with the attributes both materials read ------------------------------------
function builder() {
  const P = [], UV = [], C = [], F = [], B = [], I = [];
  const seams = []; // [a, b]: two vertices on one spot whose normals become one (a tube's seam)
  let n = 0;
  return {
    v(p, uv, c, form, bits = [0, 0, 0]) {
      P.push(p[0], p[1], p[2]);
      UV.push(uv[0], uv[1]);
      C.push(c[0], c[1], c[2]);
      F.push(form);
      B.push(bits[0], bits[1], bits[2]);
      return n++;
    },
    tri: (a, b, c) => I.push(a, b, c),
    seam: (a, b) => seams.push([a, b]),
    get n() {
      return n;
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
      g.setAttribute("aForm", new THREE.Float32BufferAttribute(F, 1));
      g.setAttribute("aBits", new THREE.Float32BufferAttribute(B, 3));
      g.setIndex(I);
      g.computeVertexNormals();
      const N = g.attributes.normal;
      for (const [a, b] of seams) {
        const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1;
        N.setXYZ(a, x / l, y / l, z / l);
        N.setXYZ(b, x / l, y / l, z / l);
      }
      g.computeBoundingSphere();
      return g;
    },
  };
}

// --- rocks -----------------------------------------------------------------------------------------------------------------
export const ROCK_FORMS = ["boulder", "slab", "outcrop", "pebbles"];
const ROCK_SINK = 0.14; // m of every rock's foot under the ground, so it sits in it on a slope too

/** A unit sphere, indexed (an icosahedron of `detail` subdivisions with its vertices welded). */
function sphere(detail) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  return mergeVertices(g);
}

/**
 * One stone's points: a sphere of `detail` pushed about by noise as `form` has it, `size` [x, y, z] across (metres
 * before the foot is flattened). Returns { pos: Float32Array, index }.
 */
function stone(form, seed, size, detail) {
  const g = sphere(detail), P = g.attributes.position, R = stream(seed);
  const [sx, sy, sz] = size;
  // an outcrop's fracture planes: points past one are pulled back onto it (a broken face, its edges still rounded)
  const cuts = [];
  if (form === "outcrop" || form === "mesa")
    for (let k = 0; k < (form === "mesa" ? 5 : 7); k++) {
      const a = R() * TAU, up = form === "mesa" ? 0.05 : (R() - 0.35) * 1.3;
      const n = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize();
      cuts.push([n, 0.62 + R() * 0.22]);
    }
  if (form === "mesa") cuts.push([new THREE.Vector3(0, 1, 0), 0.55]); // its flat top
  const v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const d = v.clone();
    let r = 1 + 0.22 * fbm(d.x * 1.2, d.y * 1.2, d.z * 1.2, seed, 3) + 0.06 * fbm(d.x * 4.1, d.y * 4.1, d.z * 4.1, seed + 5, 2);
    if (form === "pebble") r = 1 + 0.12 * fbm(d.x * 1.5, d.y * 1.5, d.z * 1.5, seed, 2);
    v.multiplyScalar(r);
    for (const [n, o] of cuts) {
      const past = v.dot(n) - o;
      if (past > 0) v.addScaledVector(n, -past * 0.9);
    }
    v.set(v.x * sx * 0.5, v.y * sy * 0.5, v.z * sz * 0.5);
    // a slab's (and a mesa's) bedding: ledges where a softer layer wore back
    if (form === "slab" || form === "mesa") {
      const layer = (v.y / (form === "mesa" ? 0.55 : 0.16)) + 0.4 * noise3(d.x * 2, 0, d.z * 2, seed + 9);
      const f = layer - Math.floor(layer), inset = 1 - 0.07 * smooth(0.55, 0.85, f) * (1 - smooth(0.85, 1, f));
      v.x *= inset;
      v.z *= inset;
    }
    P.setXYZ(i, v.x, v.y, v.z);
  }
  return { pos: P.array, index: g.index.array };
}

/** A rock form's points and triangles: { pos, index } with its foot flattened, its top `h` m up, sunk ROCK_SINK. */
function rockForm(form, seed, detail) {
  const parts = [];
  if (form === "pebbles") {
    // four to six small stones in a loose clutch, the biggest in the middle
    const R = stream(seed);
    const n = 4 + Math.floor(R() * 3);
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + R(), d = k ? 0.22 + R() * 0.3 : 0, s = (k ? 0.12 + R() * 0.14 : 0.3) * 1.6;
      const st = stone("pebble", seed + 31 * k, [s, s * (0.55 + R() * 0.25), s * (0.8 + R() * 0.3)], Math.max(1, detail - 4));
      parts.push({ ...st, at: [Math.cos(a) * d, 0, Math.sin(a) * d], foot: 0.2 });
    }
  } else {
    const size = { boulder: [1.4, 1.05, 1.15], slab: [1.7, 0.72, 1.3], outcrop: [1.15, 1.35, 1.0], mesa: [1.6, 1.9, 1.4] }[form];
    parts.push({ ...stone(form, seed, size, detail), at: [0, 0, 0], foot: { boulder: 0.22, slab: 0.2, outcrop: 0.18, mesa: 0.2 }[form] });
  }
  const pos = [], index = [];
  for (const p of parts) {
    // flatten the foot: below `foot` of its height the stone is pressed flat (it rests on something), then sunk
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.pos.length; i += 3) (y0 = Math.min(y0, p.pos[i])), (y1 = Math.max(y1, p.pos[i]));
    // (its underside pressed into the last 70% of the sink, so the ground meets it just above the press)
    const footY = y0 + (y1 - y0) * p.foot, sink = Math.min(ROCK_SINK, (y1 - y0) * 0.25), press = (0.7 * sink) / Math.max(1e-6, footY - y0);
    const base = pos.length / 3;
    for (let i = 0; i < p.pos.length; i += 3) {
      let y = p.pos[i + 1];
      if (y < footY) y = footY - (footY - y) * press;
      pos.push(p.pos[i] + p.at[0], y - footY - 0.3 * sink + p.at[1], p.pos[i + 2] + p.at[2]);
    }
    for (const i of p.index) index.push(base + i);
  }
  return { pos, index };
}

/**
 * Baked shading for a rock's vertices: ambient occlusion (low down, in hollows) times a little grain; with `look`, the
 * whole of its colour too (the strata, moss, lichen and varnish the shader would draw), for the Sendlands' kit.
 */
function rockColours(pos, index, normal, seed, look = null) {
  const n = pos.length / 3, avg = new Float32Array(n * 3), cnt = new Uint16Array(n);
  for (let t = 0; t < index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = index[t + k], b = index[t + ((k + 1) % 3)];
      for (const [x, y] of [[a, b], [b, a]]) {
        avg[x * 3] += pos[y * 3];
        avg[x * 3 + 1] += pos[y * 3 + 1];
        avg[x * 3 + 2] += pos[y * 3 + 2];
        cnt[x]++;
      }
    }
  let top = 0;
  for (let i = 1; i < pos.length; i += 3) top = Math.max(top, pos[i]);
  const L = look && lookColours(look), out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const nx = normal[i * 3], ny = normal[i * 3 + 1], nz = normal[i * 3 + 2];
    const c = cnt[i] || 1, ax = avg[i * 3] / c - x, ay = avg[i * 3 + 1] / c - y, az = avg[i * 3 + 2] / c - z;
    const hollow = clamp01((ax * nx + ay * ny + az * nz) * 9);
    const ao = (0.5 + 0.5 * smooth(-ROCK_SINK, top * 0.5 + 0.05, y)) * (1 - hollow * 0.45);
    const grain = 0.9 + 0.1 * fbm(x * 5, y * 5, z * 5, seed + 3, 2);
    let col = [ao * grain, ao * grain, ao * grain];
    if (L) {
      const band = 0.5 + 0.5 * Math.sin(y * 22 + fbm(x * 2, y * 2, z * 2, seed, 2) * 3);
      let base = mix3(L.rock2, L.rock, 0.65 + (band - 0.5) * L.strata * 0.9 + fbm(x * 3, y * 3, z * 3, seed + 1, 2) * 0.25);
      const moss = smooth(0.15, 0.75, -nz * 0.45 + ny * 0.6 + fbm(x * 4, y * 4, z * 4, seed + 7, 2) * 0.6) * L.mossAmt;
      base = mix3(base, L.moss, clamp01(moss));
      const lichen = smooth(0.35, 0.55, fbm(x * 7, y * 7, z * 7, seed + 11, 2)) * L.lichen * (ny > -0.2 ? 1 : 0);
      base = mix3(base, L.lichenCol, lichen * 0.8);
      const varnish = smooth(0.2, 0.6, fbm(x * 9, y * 1.2, z * 9, seed + 13, 2)) * L.varnish * (1 - ny * 0.5);
      base = mix3(base, L.rock2.map((v) => v * 0.55), clamp01(varnish) * 0.6);
      col = base.map((v) => v * ao * grain);
    }
    out.set(col, i * 3);
  }
  return out;
}

/** The colours of a look ([r, g, b] each) and its amounts. */
function lookColours(look) {
  return {
    rock: rgb(look.rock), rock2: rgb(look.rock2), moss: rgb(look.moss ?? "#4f7a2e"), lichenCol: rgb(look.lichenCol ?? "#c2c7a4"),
    mossAmt: look.mossAmt ?? 0, lichen: look.lichen ?? 0, varnish: look.varnish ?? 0, strata: look.strata ?? 0.3,
  };
}

// How each biome's rocks look: their stone (rock, and rock2 its darker layers), moss (and how much: on the north side and
// on ledges), lichen (pale spots on what faces up), desert varnish (dark streaks down), how strongly they are bedded, and
// the mix of forms [boulder, slab, outcrop, pebbles]. By region (the Playground's islands, Sendy Universe's districts:
// biomes.js) or by a biome's name (a World Kit world's islands, which take a biome).
const GRANITE = { rock: "#8f8b84", rock2: "#5d5a56", moss: "#56783a", mossAmt: 0.35, lichen: 0.35, lichenCol: "#c9cdb0", varnish: 0, strata: 0.15, forms: [5, 1, 2, 2] };
export const ROCK_LOOK = {
  kingdom: { ...GRANITE, rock: "#8b8478", moss: "#4f7a2e", mossAmt: 0.55, lichen: 0.25 },
  valley: { ...GRANITE, rock: "#8e8272", rock2: "#62574a", moss: "#5a842f", mossAmt: 0.45, strata: 0.3, forms: [4, 2, 1, 3] },
  forge: { rock: "#6c6f84", rock2: "#3c3c52", moss: "#6a7a5a", mossAmt: 0, lichen: 0.45, lichenCol: "#b9c0a0", varnish: 0, strata: 0.12, forms: [3, 1, 5, 1] },
  frontier: { rock: "#c07a52", rock2: "#8a4632", lichen: 0.08, lichenCol: "#d8a040", varnish: 0.5, strata: 0.85, forms: [2, 4, 3, 1] },
  town: GRANITE,
  sendlings: GRANITE,
  // Sendy Universe's districts
  palace: { rock: "#d9d4e2", rock2: "#a9a3b8", lichen: 0.1, strata: 0.2, forms: [3, 2, 1, 2] },
  heights: { ...GRANITE, rock: "#8c8e96", rock2: "#5a5c66", moss: "#6f8a4e", mossAmt: 0.25, lichen: 0.6, forms: [4, 1, 4, 2] },
  gardens: { ...GRANITE, mossAmt: 0.4 },
  fair: { rock: "#cdb68e", rock2: "#9c8158", lichen: 0.1, lichenCol: "#e0c27a", varnish: 0.15, strata: 0.6, forms: [3, 3, 1, 2] },
  commons: { ...GRANITE, mossAmt: 0.5 },
  quarter: { ...GRANITE, rock: "#8e8272", rock2: "#62574a", mossAmt: 0.4 },
  farms: { ...GRANITE, rock: "#8e8272", rock2: "#62574a", mossAmt: 0.45 },
  treasury: { rock: "#c47652", rock2: "#86402e", lichen: 0.06, lichenCol: "#d8a040", varnish: 0.55, strata: 0.9, forms: [2, 4, 3, 1] },
  // Send Surfing's shores
  basalt: { rock: "#454043", rock2: "#1b181a", lichen: 0.12, lichenCol: "#8f9a72", strata: 0.2, forms: [4, 1, 5, 2] },
  chalk: { rock: "#ece4d0", rock2: "#b3a88f", moss: "#6f8a4e", mossAmt: 0.2, lichen: 0.2, strata: 0.7, forms: [3, 3, 3, 1] },
  regolith: { rock: "#a4a5b0", rock2: "#5a5b66", lichen: 0, strata: 0, forms: [6, 1, 2, 3] },
  keep: { ...GRANITE, rock: "#7a776f", rock2: "#4c4a45", moss: "#3f6a2a", mossAmt: 0.8, lichen: 0.2, forms: [5, 1, 2, 3] },
};
const LOOK_BY_NAME = {
  "Crystal garden": "palace", "Alpine heights": "heights", "Blossom gardens": "gardens", "Palm boardwalk": "fair", Parkland: "commons",
  Orchard: "quarter", "Wildflower meadow": "farms", "Red-rock desert": "treasury", "Old forest": "keep",
};
/** A region's rock look: its own, its biome's (by name), or granite. */
export function rockLook(region, biome = null) {
  return ROCK_LOOK[region] ?? ROCK_LOOK[LOOK_BY_NAME[biome?.name]] ?? GRANITE;
}

/** The far rocks' sphere detail (near: 6). */
export const FAR_DETAIL = 3;
const rockGeos = new Map();
/**
 * Every rock form in one geometry (aForm its form), each with its collider: { geometry, forms: [{ r, h }] }. `detail`
 * 6 near, FAR_DETAIL the far stand-in's (props.js swaps them by distance).
 */
export function rockSet(detail = 6) {
  if (rockGeos.has(detail)) return rockGeos.get(detail);
  const geos = [], forms = [];
  ROCK_FORMS.forEach((form, f) => {
    const { pos, index } = rockForm(form, 4101 + f * 97, detail);
    const B = builder();
    for (let i = 0; i < pos.length; i += 3) B.v([pos[i], pos[i + 1], pos[i + 2]], [0, 0], [1, 1, 1], f);
    for (let i = 0; i < index.length; i += 3) B.tri(index[i], index[i + 1], index[i + 2]);
    const g = B.geometry();
    g.setAttribute("color", new THREE.Float32BufferAttribute(rockColours(pos, index, g.attributes.normal.array, 4101 + f * 97), 3));
    geos.push(g);
    let r = 0, h = 0;
    for (let i = 0; i < pos.length; i += 3) (r = Math.max(r, Math.hypot(pos[i], pos[i + 2]))), (h = Math.max(h, pos[i + 1]));
    forms.push({ form, r: +(r * 0.85).toFixed(2), h: +h.toFixed(2) });
  });
  const set = { detail, geometry: mergeGeometries(geos), forms };
  rockGeos.set(detail, set);
  return set;
}

// --- cactuses --------------------------------------------------------------------------------------------------------------
export const CACTUS_FORMS = ["saguaro", "saguaro2", "pear", "barrel"];
const PART = { body: 0, flower: 1, fruit: 2, pad: 3 };
const AREOLE = 0.06; // m between a rib's areoles (a pad's are AREOLE × 0.75 apart)
const SAGUARO = rgb("#5f8446"), SAGUARO_TOP = rgb("#7d9a52"), CORK = rgb("#8a7c5e"), PEAR = rgb("#6f9a58"), PEAR_RIM = rgb("#97b06a");
const BARREL = rgb("#5a8545"), CREAM = rgb("#f4efdf"), YELLOW = rgb("#f2c53a"), GOLD = rgb("#e8a632"), MAGENTA = rgb("#b42e5c"), BLUSH = rgb("#d8506a");

/** Parallel-transported frames along a spine of points: [{ t, u, w }]. */
function frames(pts) {
  const out = [];
  let u = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    if (!u) u = Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    u = u.clone().addScaledVector(t, -u.dot(t)).normalize();
    out.push({ t, u, w: new THREE.Vector3().crossVectors(t, u) });
  }
  return out;
}

/**
 * A ribbed stem through spine points [[x, y, z, r]]: `ribs` ribs, `per` sides each, `depth` how deep the valleys go;
 * closed over its last point with a tip. colour(y, crest) its colour; uv: (rib phase, crests at whole numbers; areole
 * steps along it).
 */
/** Building the far stand-ins (cactusSet(true)): the builders take fewer vertices. */
let LO = false;

function ribbed(B, pts, { ribs, per = 3, depth = 0.14, form, colour, cellW }) {
  if (LO) per = 1; // (afar: a fluted column, a vertex a rib; the shader draws the areoles and the haze)
  const F = frames(pts), sides = ribs * per, rings = [];
  let len = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    const { u, w } = F[i], ring = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * TAU, crest = Math.pow(0.5 + 0.5 * Math.cos(a * ribs), 0.7);
      const r = pts[i][3] * (1 - depth + depth * crest);
      const dx = u.x * Math.cos(a) + w.x * Math.sin(a), dy = u.y * Math.cos(a) + w.y * Math.sin(a), dz = u.z * Math.cos(a) + w.z * Math.sin(a);
      const p = [pts[i][0] + dx * r, pts[i][1] + dy * r, pts[i][2] + dz * r];
      ring.push(B.v(p, [k / per, len / AREOLE], colour(p[1], crest), form, [PART.body, cellW, 0]));
    }
    B.seam(ring[0], ring[sides]);
    rings.push(ring);
  }
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < sides; k++) {
      const a = rings[i][k], b = rings[i][k + 1], c = rings[i + 1][k], d = rings[i + 1][k + 1];
      B.tri(a, b, c);
      B.tri(b, d, c);
    }
  // the tip: a point just past the last ring, in its axis
  const last = pts[pts.length - 1], t = F[F.length - 1].t;
  const tip = B.v([last[0] + t.x * last[3] * 0.5, last[1] + t.y * last[3] * 0.5, last[2] + t.z * last[3] * 0.5], [0, len / AREOLE], colour(last[1], 1), form, [PART.body, cellW, 0]);
  const top = rings[rings.length - 1];
  for (let k = 0; k < sides; k++) B.tri(top[k], top[k + 1], tip);
}

/** A rounded tip's radius profile: r through most of the length, closing over the last `cap` m like a dome. */
const dome = (r, s, len, cap) => (s < len - cap ? r : r * Math.sqrt(Math.max(0.02, 1 - ((s - (len - cap)) / cap) ** 2)));
/** Distances along a stem from `a` to `b`: about every `step` m, and four more rings over its last `cap` m (its dome). */
function steps(a, b, step, cap) {
  const out = [], n = Math.max(1, Math.round((b - cap - a) / (step * (LO ? 1.8 : 1)))), nc = LO ? 2 : 4;
  for (let i = 0; i <= n; i++) out.push(a + ((b - cap - a) * i) / n);
  for (let i = 1; i <= nc; i++) out.push(b - cap + (cap * Math.sin((i / nc) * (Math.PI / 2)) ** 1.2));
  return out;
}

/** A flower: petals round a centre, facing `n`, `s` across. */
function flower(B, at, n, s, petal, heart, form) {
  const N = new THREE.Vector3(...n).normalize(), U = new THREE.Vector3(N.y > 0.9 ? 1 : 0, N.y > 0.9 ? 0 : 1, 0).cross(N).normalize(), W = new THREE.Vector3().crossVectors(N, U);
  const P = (r, a, up) => [at[0] + (U.x * Math.cos(a) + W.x * Math.sin(a)) * r + N.x * up, at[1] + (U.y * Math.cos(a) + W.y * Math.sin(a)) * r + N.y * up, at[2] + (U.z * Math.cos(a) + W.z * Math.sin(a)) * r + N.z * up];
  const bits = [PART.flower, 0, 0];
  const c = B.v(P(0, 0, s * 0.12), [0, 0], heart, form, bits);
  const ring = [], NP = LO ? 8 : 16;
  for (let k = 0; k < NP; k++) {
    const a = (k / NP) * TAU, tipOf = k % 2 === 0;
    ring.push(B.v(P(tipOf ? s * 0.5 : s * 0.22, a, tipOf ? s * 0.28 : s * 0.1), [0, 0], tipOf ? petal : mix3(petal, heart, 0.3), form, bits));
  }
  for (let k = 0; k < NP; k++) B.tri(c, ring[k], ring[(k + 1) % NP]);
  // under the petals, so it shows from below too
  const back = B.v(P(0, 0, -s * 0.1), [0, 0], mix3(petal, [0.4, 0.5, 0.3], 0.5), form, bits);
  for (let k = 0; k < NP; k++) B.tri(back, ring[(k + 1) % NP], ring[k]);
}

/** A small ovoid (a fruit), `s` long along `n`. */
function ovoid(B, at, n, s, colour, form, part = PART.fruit) {
  const N = new THREE.Vector3(...n).normalize(), U = new THREE.Vector3(N.y > 0.9 ? 1 : 0, N.y > 0.9 ? 0 : 1, 0).cross(N).normalize(), W = new THREE.Vector3().crossVectors(N, U);
  const rows = [], J = LO ? 2 : 4, K = LO ? 4 : 6;
  for (let j = 0; j <= J; j++) {
    const v = j / J, r = Math.sin(v * Math.PI) * s * 0.32, up = (v - 0.5) * s, row = [];
    for (let k = 0; k <= K; k++) {
      const a = (k / K) * TAU;
      const p = [at[0] + (U.x * Math.cos(a) + W.x * Math.sin(a)) * r + N.x * up, at[1] + (U.y * Math.cos(a) + W.y * Math.sin(a)) * r + N.y * up, at[2] + (U.z * Math.cos(a) + W.z * Math.sin(a)) * r + N.z * up];
      row.push(B.v(p, [0, 0], colour.map((c) => c * (0.75 + 0.25 * v)), form, [part, 0, 0]));
    }
    if (j) B.seam(row[0], row[K]);
    rows.push(row);
  }
  for (let j = 0; j < J; j++)
    for (let k = 0; k < K; k++) {
      const a = rows[j][k], b = rows[j][k + 1], c = rows[j + 1][k], d = rows[j + 1][k + 1];
      B.tri(a, b, c);
      B.tri(b, d, c);
    }
}

/** A saguaro: a trunk `h` m tall and its arms [height, turn, out, up]; corky at the foot, paler new growth on top. */
function saguaro(B, form, seed, h, arms) {
  const R = stream(seed), lean = [(R() - 0.5) * 0.25, (R() - 0.5) * 0.25];
  const colour = (y, crest) => {
    let c = mix3(SAGUARO, SAGUARO_TOP, smooth(h - 1.2, h, y));
    c = mix3(c, CORK, (1 - smooth(0.15, 0.65, y)) * 0.85);
    const ao = 0.55 + 0.45 * smooth(-0.2, 0.6, y);
    return c.map((v) => v * (0.72 + 0.28 * crest) * ao);
  };
  const trunk = [];
  for (const s of steps(-0.25, h, h / 11, 0.4)) {
    const k = Math.max(0, s) / h;
    trunk.push([lean[0] * k * k * h * 0.15, s, lean[1] * k * k * h * 0.15, dome(0.34 + 0.04 * Math.sin(k * Math.PI) - 0.06 * k, s, h, 0.4)]);
  }
  ribbed(B, trunk, { ribs: 12, per: 3, depth: 0.13, form, colour, cellW: (TAU * 0.34) / 12 });
  for (const [ay, turn, out, up] of arms) {
    // out from the trunk (starting inside it), a little down, then round an elbow and up
    const pts = [], dx = Math.cos(turn), dz = Math.sin(turn), ar = 0.21, el = 0.28;
    for (let s = 0.05; s <= out; s += 0.13) pts.push([dx * s, ay - 0.06 * Math.sin((s / out) * Math.PI), dz * s, ar]);
    for (let k = 1; k <= 5; k++) {
      const a = (k / 5) * (Math.PI / 2);
      pts.push([dx * (out + Math.sin(a) * el), ay + (1 - Math.cos(a)) * el, dz * (out + Math.sin(a) * el), ar]);
    }
    const x = dx * (out + el), z = dz * (out + el), y0 = ay + el;
    for (const s of steps(0.12, up, 0.2, 0.22)) pts.push([x + dx * s * 0.06, y0 + s, z + dz * s * 0.06, dome(ar, s, up, 0.22)]);
    ribbed(B, pts, { ribs: 10, per: 2, depth: 0.15, form, colour: (y, c) => colour(Math.max(y, 0.7), c), cellW: (TAU * ar) / 10 });
  }
  // the crown's flowers (in bloom) and fruit (in season)
  for (let k = 0; k < 6; k++) {
    const a = k * 1.08 + R(), r = 0.2;
    const at = [Math.cos(a) * r + lean[0] * h * 0.15, h - 0.08 - R() * 0.12, Math.sin(a) * r + lean[1] * h * 0.15];
    if (k % 2 === 0) flower(B, at, [Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6], 0.12, CREAM, YELLOW, form);
    else ovoid(B, at, [Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3], 0.07, MAGENTA, form);
  }
}

/** A prickly pear: a stack of pads, each growing off the one under it, fruit and flowers on the top pads' rims. */
function pear(B, form, seed) {
  const R = stream(seed), pads = [];
  const grow = (base, up, plane, size, depth) => {
    // a pad: an ellipse `size` across in the plane (up, side), thin through its normal
    const U = new THREE.Vector3(...up).normalize(), Np = new THREE.Vector3(...plane).addScaledVector(U, -new THREE.Vector3(...plane).dot(U)).normalize(), S = new THREE.Vector3().crossVectors(U, Np);
    const a = size * 0.62, b = size, t = size * 0.13, c = new THREE.Vector3(...base).addScaledVector(U, b * 0.92);
    pads.push({ c, U, S, Np, a, b, t, depth });
    if (depth >= 2 || pads.length >= 11) return;
    const kids = depth === 0 ? 2 : 1 + (R() < 0.6 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      const side = (k === 0 ? -1 : 1) * (0.3 + R() * 0.5);
      const at = c.clone().addScaledVector(U, b * 0.82).addScaledVector(S, side * a * 0.7);
      const nu = U.clone().multiplyScalar(1).addScaledVector(S, side * 0.9).normalize();
      nu.y = Math.max(nu.y, 0.35);
      const twist = (R() - 0.5) * 1.4, np = Np.clone().applyAxisAngle(nu.clone().normalize(), twist);
      grow([at.x, at.y, at.z], [nu.x, nu.y, nu.z], [np.x, np.y, np.z], size * (0.82 + R() * 0.15), depth + 1);
    }
  };
  for (let k = 0; k < 3; k++) {
    const a = k * 2.2 + R() * 0.6, tilt = 0.25 + R() * 0.35;
    grow([Math.cos(a) * 0.12, -0.1, Math.sin(a) * 0.12], [Math.cos(a) * tilt, 1, Math.sin(a) * tilt], [Math.cos(a + 1.6), 0, Math.sin(a + 1.6)], 0.24 + R() * 0.05, 0);
  }
  for (const p of pads) {
    // a lens: rows round the rim from one face's middle to the other's, uv the pad's own metres (its areoles' grid)
    const rows = [], RU = LO ? 6 : 10, RV = LO ? 2 : 4;
    for (let j = 0; j <= RV; j++) {
      const v = j / RV, ph = (v - 0.5) * Math.PI, ring = [];
      for (let k = 0; k <= RU; k++) {
        const a = (k / RU) * TAU, cx = Math.cos(a) * Math.cos(ph), cy = Math.sin(a) * Math.cos(ph), cz = Math.sin(ph);
        const pt = p.c.clone().addScaledVector(p.S, cx * p.a).addScaledVector(p.U, cy * p.b).addScaledVector(p.Np, cz * p.t);
        const rim = 1 - Math.abs(Math.sin(ph)), ao = 0.6 + 0.4 * smooth(-0.1, 0.5, pt.y);
        const col = mix3(PEAR, PEAR_RIM, rim * 0.6 + p.depth * 0.12).map((c) => c * ao);
        ring.push(B.v([pt.x, pt.y, pt.z], [(cx * p.a) / (AREOLE * 0.75), (cy * p.b) / (AREOLE * 0.75)], col, form, [PART.pad, AREOLE * 0.75, 0]));
      }
      B.seam(ring[0], ring[RU]);
      rows.push(ring);
    }
    for (let j = 0; j < RV; j++)
      for (let k = 0; k < RU; k++) {
        const a = rows[j][k], b = rows[j][k + 1], c = rows[j + 1][k], d = rows[j + 1][k + 1];
        B.tri(a, b, c);
        B.tri(b, d, c);
      }
    if (p.depth < 2) continue;
    // on a top pad's rim: fruit (tunas), and flowers when it blooms
    for (let k = 0; k < 2; k++) {
      const a = Math.PI * (0.32 + 0.36 * k) + (R() - 0.5) * 0.3;
      const at = p.c.clone().addScaledVector(p.S, Math.cos(a) * p.a * 1.02).addScaledVector(p.U, Math.sin(a) * p.b * 1.02);
      const out = p.S.clone().multiplyScalar(Math.cos(a)).addScaledVector(p.U, Math.sin(a));
      if ((k + pads.indexOf(p)) % 2) ovoid(B, [at.x, at.y, at.z], [out.x, out.y, out.z], 0.075, MAGENTA, form);
      else flower(B, [at.x, at.y, at.z], [out.x, out.y + 0.4, out.z], 0.1, YELLOW, GOLD, form);
    }
  }
}

/** A barrel: a squat ribbed globe, a ring of flowers (and fruit) round its crown. */
function barrel(B, form, seed) {
  const R = stream(seed), H = 0.68, RB = 0.36, pts = [];
  for (const s of steps(-0.12, H, H / 7, 0.26)) {
    const k = clamp01((s + 0.12) / (H + 0.12));
    pts.push([0, s, 0, dome(RB * (0.82 + 0.3 * Math.sin(k * Math.PI * 0.85)), s, H, 0.26)]);
  }
  const colour = (y, crest) => mix3(BARREL, SAGUARO_TOP, smooth(H - 0.25, H, y) * 0.6).map((v) => v * (0.68 + 0.32 * crest) * (0.6 + 0.4 * smooth(-0.1, 0.35, y)));
  ribbed(B, pts, { ribs: 18, per: 3, depth: 0.16, form, colour, cellW: (TAU * RB) / 18 });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + R() * 0.3, r = 0.11;
    const at = [Math.cos(a) * r, H - 0.02, Math.sin(a) * r];
    if (k % 3 === 2) ovoid(B, at, [Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4], 0.06, YELLOW, form);
    else flower(B, at, [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5], 0.09, k % 2 ? BLUSH : GOLD, YELLOW, form);
  }
}

const cactusGeos = [null, null];
/** Every cactus form in one geometry (aForm its form, aBits [part, areole cell width]), each with its collider. */
export function cactusSet(far = false) {
  if (cactusGeos[+far]) return cactusGeos[+far];
  LO = far; // (the far stand-in: half the ribs' vertices, fewer rings, smaller pads; the same forms and sizes)
  try {
    const geos = [], forms = [];
    CACTUS_FORMS.forEach((form, f) => {
      const B = builder();
      if (form === "saguaro") saguaro(B, f, 51, 4.3, [[1.7, 0.4, 0.42, 1.25], [2.25, 0.4 + Math.PI + 0.35, 0.36, 0.85]]);
      else if (form === "saguaro2") saguaro(B, f, 77, 5.1, [[1.5, 1.2, 0.5, 1.6], [2.4, 1.2 + 2.3, 0.38, 1.0], [2.9, 1.2 + 4.2, 0.34, 0.7]]);
      else if (form === "pear") pear(B, f, 23);
      else barrel(B, f, 9);
      const g = B.geometry(), P = g.attributes.position;
      let r = 0, h = 0;
      for (let i = 0; i < P.count; i++) h = Math.max(h, P.getY(i));
      // its collider: the trunk's (a saguaro's arms reach out over you), a pear's or barrel's whole width
      for (let i = 0; i < P.count; i++) if (form.startsWith("saguaro") ? P.getY(i) < 1.2 : true) r = Math.max(r, Math.hypot(P.getX(i), P.getZ(i)));
      geos.push(g);
      forms.push({ form, r: +(form === "pear" ? r * 0.7 : r).toFixed(2), h: +h.toFixed(2) });
    });
    cactusGeos[+far] = { geometry: mergeGeometries(geos), forms };
  } finally {
    LO = false;
  }
  return cactusGeos[+far];
}
/** How a biome mixes its cactuses: [saguaro, saguaro2, pear, barrel]. */
const CACTUS_MIX = [3, 2, 3, 2];

// --- the materials ---------------------------------------------------------------------------------------------------------
// a vertex of another form folds to nothing; a flower shows only on one in bloom, fruit on one in fruit
const FOLD = /* glsl */ `
#ifdef USE_INSTANCING_COLOR
  if (abs(aForm - floor(instanceColor.r * 8.0)) > 0.5) transformed = vec3(0.0);
  #ifdef NAT_CACTUS
  {
    float nBits = floor(instanceColor.g * 4.0);
    if (aBits.x > 0.5 && aBits.x < 1.5 && nBits < 1.5) transformed = vec3(0.0);
    if (aBits.x > 1.5 && aBits.x < 2.5 && mod(nBits, 2.0) < 0.5) transformed = vec3(0.0);
  }
  #endif
#endif
`;
const NOISE = /* glsl */ `
float natH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float natN(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(natH(i), natH(i + vec3(1, 0, 0)), f.x), mix(natH(i + vec3(0, 1, 0)), natH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(natH(i + vec3(0, 0, 1)), natH(i + vec3(1, 0, 1)), f.x), mix(natH(i + vec3(0, 1, 1)), natH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;
const VERT_HEAD = /* glsl */ `
attribute float aForm;
attribute vec3 aBits;
varying vec3 vLocal;
varying vec3 vWN;
varying vec3 vBits;
varying vec2 vNatUv;
varying float vShade;
`;
const VERT_BODY = /* glsl */ `
vLocal = position;
vBits = aBits;
vNatUv = uv;
vShade = 1.0;
#ifdef USE_INSTANCING_COLOR
  vShade = 0.82 + 0.36 * instanceColor.b;
#endif
#ifdef USE_INSTANCING
  vWN = normalize(mat3(instanceMatrix) * objectNormal);
#else
  vWN = normal;
#endif
${FOLD}
`;
// (the colour attribute is the shading baked in: the instance colour is data, never a tint)
const COLOR_VERT = /* glsl */ `
#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
  vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR
  vColor.rgb *= color;
#endif
`;

// the rock: strata, grain, moss and lichen, desert varnish; the grain bumps the normal (fading out with distance)
const ROCK_FRAG = /* glsl */ `
float nPx = length(fwidth(vLocal));
// the grain (a 6 cm period): its colour while a pixel is under a third of that, its bump only while the period spans 8 or
// more (a bump from screen derivatives works per 2×2 pixels: finer, it breaks into blocks)
float nGrain = natN(vLocal * 17.0);
float nFine = mix(nGrain, 0.5, smoothstep(0.01, 0.04, nPx));
float nFineB = mix(nGrain, 0.5, smoothstep(0.003, 0.008, nPx));
float nMid = natN(vLocal * 5.0 + 11.0);
float nBand = 0.5 + 0.5 * sin(vLocal.y * 22.0 + nMid * 3.0);
vec3 nCol = mix(uRock2, uRock, clamp(0.65 + (nBand - 0.5) * uStrata * 0.9 + (nMid - 0.5) * 0.5, 0.0, 1.0));
nCol *= (0.86 + 0.28 * nFine) * vShade;
float nMoss = smoothstep(0.15, 0.75, -vWN.z * 0.45 + vWN.y * 0.6 + (nMid - 0.5) * 1.2) * uMossAmt;
nCol = mix(nCol, uMoss * (0.75 + 0.5 * nFine), clamp(nMoss, 0.0, 1.0));
float nLichen = smoothstep(0.62, 0.7, natN(vLocal * 7.0 + 3.1)) * uLichen * step(-0.2, vWN.y);
nCol = mix(nCol, uLichenCol, nLichen * 0.8);
float nVarn = smoothstep(0.55, 0.8, natN(vec3(vLocal.x * 9.0, vLocal.y * 1.2, vLocal.z * 9.0))) * uVarnish * (1.0 - vWN.y * 0.5);
nCol = mix(nCol, uRock2 * 0.5, clamp(nVarn, 0.0, 1.0) * 0.6);
diffuseColor.rgb *= nCol;
float tBumpH = nFineB * 0.6 + nBand * uStrata * 0.4 * (1.0 - smoothstep(0.03, 0.08, nPx));
`;
// the cactus: its areoles on the ribs' crests (a pad's dotted over it), each a felt dot with a star of spines; from afar
// the spines are a pale haze on the crests
const CACTUS_FRAG = /* glsl */ `
float tBumpH = 0.0;
if (vBits.x < 0.5 || vBits.x > 2.5) {
  bool nPad = vBits.x > 2.5;
  vec2 nCell = vNatUv;
  if (nPad && mod(floor(nCell.y), 2.0) > 0.5) nCell.x += 0.5;
  vec2 nQ = vec2(fract(nCell.x + (nPad ? 0.0 : 0.5)) - 0.5, fract(nCell.y) - 0.5);
  vec2 nM = nQ * vec2(nPad ? vBits.z : vBits.z, nPad ? vBits.z : ${AREOLE.toFixed(3)});
  float nD = length(nM);
  // a pixel's footprint in metres, round the rib and up it: the felt dots (5 mm) and spines (a few mm across) only while a
  // pixel is finer than they are; coarser, they're the pale haze on the crests (no moiré, no banding)
  vec2 nW = fwidth(vNatUv) * vec2(vBits.z, nPad ? vBits.z : ${AREOLE.toFixed(3)});
  float nPx = max(nW.x, nW.y);
  float nNear = 1.0 - smoothstep(0.0012, 0.0028, nPx);
  float nBarrel = step(2.5, aFormV);
  float nFelt = 1.0 - smoothstep(0.005, 0.005 + nPx, nD);
  vec2 nCellId = floor(nCell);
  float nSeed = natH(vec3(nCellId, aFormV));
  float nAng = atan(nM.y, nM.x) + nSeed * 6.2831;
  float nLen = mix(0.026, 0.05, nBarrel) * (nPad ? 0.6 : 1.0);
  float nRay = smoothstep(0.86, 0.985, cos(nAng * (nPad ? 2.0 : 5.0))) * (1.0 - smoothstep(nLen * 0.6, nLen, nD)) * step(0.004, nD);
  vec3 nSpine = mix(vec3(0.93, 0.9, 0.8), vec3(0.78, 0.36, 0.22), nBarrel * 0.7);
  vec3 nFeltCol = nPad ? vec3(0.55, 0.42, 0.24) : vec3(0.85, 0.8, 0.7);
  diffuseColor.rgb = mix(diffuseColor.rgb, nFeltCol * 0.9, nFelt * nNear);
  diffuseColor.rgb = mix(diffuseColor.rgb, nSpine, nRay * nNear * 0.9);
  float nCrest = nPad ? 0.25 : smoothstep(0.35, 0.0, abs(nQ.x));
  diffuseColor.rgb = mix(diffuseColor.rgb, nSpine * 0.9, (1.0 - nNear) * nCrest * mix(0.18, 0.4, nBarrel));
  diffuseColor.rgb *= vShade;
  tBumpH = (nFelt * 0.6 + (1.0 - nD * 10.0) * 0.1) * nNear; // (the felt's bump fades with it)
}
`;
const BUMP = /* glsl */ `
{
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float dbx = dFdx(tBumpH), dby = dFdy(tBumpH);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dbx * r1 + dby * r2);
  normal = normalize(abs(det) * normal - grad * uBump);
}
`;

const natMats = new Map();
/**
 * The material for a natural kind ("rock" in a look, or "cactus"): Lambert (no shine, like the trees' bark and leaves)
 * over the baked shading, its detail drawn in the shader; and its shadow's material (the same forms folded away).
 */
export function natureMaterial(kind, look = GRANITE) {
  const key = kind === "rock" ? `rock|${look.rock}|${look.rock2}|${look.mossAmt}|${look.lichen}|${look.varnish}|${look.strata}|${look.moss}` : kind;
  if (natMats.has(key)) return natMats.get(key);
  const cactus = kind === "cactus";
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = cactus ? "NatureCactus" : "NatureRock";
  const L = lookColours(look);
  const uni = cactus
    ? { uBump: { value: 0.25 } }
    : {
        uRock: { value: new THREE.Color().setRGB(...L.rock) }, uRock2: { value: new THREE.Color().setRGB(...L.rock2) }, uMoss: { value: new THREE.Color().setRGB(...L.moss) },
        uLichenCol: { value: new THREE.Color().setRGB(...L.lichenCol) }, uMossAmt: { value: L.mossAmt }, uLichen: { value: L.lichen },
        uVarnish: { value: L.varnish }, uStrata: { value: L.strata }, uBump: { value: 0.6 },
      };
  if (cactus) mat.defines = { NAT_CACTUS: "" };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_HEAD}\nvarying float aFormV;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_BODY}\naFormV = aForm;`)
      .replace("#include <color_vertex>", COLOR_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vLocal;\nvarying vec3 vWN;\nvarying vec3 vBits;\nvarying vec2 vNatUv;\nvarying float vShade;\nvarying float aFormV;\nuniform float uBump;\n${
          cactus ? "" : "uniform vec3 uRock, uRock2, uMoss, uLichenCol;\nuniform float uMossAmt, uLichen, uVarnish, uStrata;"
        }\n${NOISE}`,
      )
      .replace("#include <color_fragment>", `#include <color_fragment>\n${cactus ? CACTUS_FRAG : ROCK_FRAG}`)
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>\n${BUMP}`);
  };
  mat.customProgramCacheKey = () => (cactus ? "natCactus1" : "natRock1");
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.name = `${mat.name}Depth`;
  if (cactus) depth.defines = { NAT_CACTUS: "" };
  depth.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aForm;\nattribute vec3 aBits;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${FOLD}`);
  };
  depth.customProgramCacheKey = () => (cactus ? "natCactusDepth1" : "natRockDepth1");
  const out = { mat, depth };
  natMats.set(key, out);
  return out;
}

// --- planting --------------------------------------------------------------------------------------------------------------
/** The form a spot grows ([w0, w1, …] weights, one per form): the same everywhere, nothing drawn from a stream. */
export function formAt(x, z, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = h01(x, z, 41) * sum;
  for (let i = 0; i < weights.length; i++) if ((t -= weights[i]) < 0) return i;
  return weights.length - 1;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _t = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
/**
 * Plants a natural kind ("rock" or "cactus") at `pts` ([{ x, y, z, s, sy, ry }]: where, its scale (sy up, if it has its
 * own), its turn) in `region`'s look: one instanced mesh, a form per spot (formAt) at its own size, leaning a little;
 * each one's collider through `colliders.circle` (a rock you can stand on, a cactus you can't; a clutch of pebbles none).
 * `biome` is the region's (biomes.js biomeOf), for a World Kit world's islands. Returns the mesh.
 */
export function plantNature(kind, region, pts, { colliders = null, biome = null, detail = 6, tag = kind, y0 = null } = {}) {
  const rock = kind === "rock";
  const look = rock ? rockLook(region, biome) : null;
  const set = rock ? rockSet(detail) : cactusSet();
  const weights = rock ? look.forms ?? GRANITE.forms : CACTUS_MIX;
  const { mat, depth } = natureMaterial(kind, look ?? GRANITE);
  const im = new THREE.InstancedMesh(set.geometry, mat, pts.length);
  im.customDepthMaterial = depth;
  im.name = `${kind}-${region}`;
  im.castShadow = true;
  im.receiveShadow = true;
  pts.forEach((o, i) => {
    const f = formAt(o.x, o.z, weights), F = set.forms[f];
    // a rock's size: pebbles to boulders (a boulder up to half again); a cactus's: its form's own
    const k = rock ? (F.form === "pebbles" ? 1 : 0.75 + h01(o.x, o.z, 43) * (F.form === "boulder" ? 0.9 : 0.55)) : 1;
    const s = o.s * k, sy = (o.sy ?? o.s) * k;
    // a lean: a few degrees any way (a barrel's toward the south, the sun's side)
    const lean = rock ? 0.08 : F.form === "barrel" ? 0.16 : F.form === "pear" ? 0.05 : 0.06;
    const la = F.form === "barrel" ? Math.PI * 0.5 + (h01(o.x, o.z, 47) - 0.5) * 0.6 : h01(o.x, o.z, 47) * TAU;
    const lm = lean * (0.4 + 0.6 * h01(o.x, o.z, 49));
    _t.setFromAxisAngle(_p.set(Math.cos(la), 0, Math.sin(la)), lm);
    _q.setFromEuler(_e.set(0, o.ry ?? 0, 0)).premultiply(_t);
    _m.compose(_p.set(o.x, o.y ?? 0, o.z), _q, _s.set(s, sy, s));
    im.setMatrixAt(i, _m);
    const bloom = rock ? 0 : (h01(o.x, o.z, 53) < 0.4 ? 2 : 0) + (h01(o.x, o.z, 59) < 0.45 ? 1 : 0);
    im.setColorAt(i, _c.setRGB((f + 0.5) / 8, (bloom + 0.5) / 4, h01(o.x, o.z, 61)));
    if (colliders && !(rock && F.form === "pebbles")) colliders.circle({ x: o.x, z: o.z, r: F.r * s, y0: y0 ?? o.y ?? 0, y1: (o.y ?? 0) + F.h * sy, wall: true, walk: rock, tag });
  });
  im.instanceMatrix.needsUpdate = true;
  im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  // its far stand-in (props.js shows it past the near reach): fewer vertices, the same instances and look
  const far = new THREE.InstancedMesh((rock ? rockSet(FAR_DETAIL) : cactusSet(true)).geometry, mat, pts.length);
  far.instanceMatrix = im.instanceMatrix;
  far.instanceColor = im.instanceColor;
  far.customDepthMaterial = depth;
  far.name = `${im.name}-far`;
  far.castShadow = far.receiveShadow = true;
  far.visible = false;
  far.computeBoundingSphere();
  im.userData.far = far;
  return im;
}

// --- the Sendlands' kit: the same shapes with their colours baked in -------------------------------------------------------
const bakedCache = new Map();
/**
 * A natural shape for realm/citadel/kit.js's batches: { pos, nrm, col } (non-indexed, at its foot, front +z), its whole
 * colour in `col` (the kit's material has no shader of its own). kind: a rock form ("boulder", "slab", "outcrop",
 * "pebbles", "mesa") in a look ({ rock, rock2, moss, mossAmt, lichen, varnish, strata }), or a cactus form.
 */
export function bakedNature(kind, look = GRANITE, seed = 1) {
  const key = `${kind}|${seed}|${JSON.stringify(look)}`;
  if (bakedCache.has(key)) return bakedCache.get(key);
  let g;
  if (ROCK_FORMS.includes(kind) || kind === "mesa") {
    const { pos, index } = rockForm(kind, 5003 + seed * 131, 5);
    const B = builder();
    for (let i = 0; i < pos.length; i += 3) B.v([pos[i], pos[i + 1], pos[i + 2]], [0, 0], [1, 1, 1], 0);
    for (let i = 0; i < index.length; i += 3) B.tri(index[i], index[i + 1], index[i + 2]);
    g = B.geometry();
    g.setAttribute("color", new THREE.Float32BufferAttribute(rockColours(pos, index, g.attributes.normal.array, seed, look), 3));
  } else {
    const B = builder(), f = CACTUS_FORMS.indexOf(kind);
    if (kind === "pear") pear(B, f, 23 + seed);
    else if (kind === "barrel") barrel(B, f, 9 + seed);
    else saguaro(B, f, 51 + seed, 4.3, [[1.7, 0.4, 0.42, 1.25], [2.25, 0.4 + Math.PI + 0.35, 0.36, 0.85]]);
    g = B.geometry();
    // (no shader here: the flowers stay, the fruit goes, the spines are a pale haze on the crests)
    const C = g.attributes.color, Bt = g.attributes.aBits, U = g.attributes.uv;
    for (let i = 0; i < C.count; i++)
      if (Bt.getX(i) === PART.body) {
        const crest = 1 - Math.min(1, Math.abs(U.getX(i) - Math.round(U.getX(i))) * 3);
        C.setXYZ(i, ...mix3([C.getX(i), C.getY(i), C.getZ(i)], [0.85, 0.82, 0.7], crest * 0.18));
      }
  }
  const n = g.toNonIndexed();
  const out = { pos: n.attributes.position.array, nrm: n.attributes.normal.array, col: n.attributes.color.array };
  bakedCache.set(key, out);
  return out;
}

// --- the Sendlands' small plants and wood: ferns, reeds, dry brush, succulents, mushrooms, logs, stumps, dead trees ------
// (bakedPlant: like bakedNature, { pos, nrm, col } at its foot with its colour baked in; leaves and blades are two-sided)
const BARK = rgb("#5c4636"), BARK_DK = rgb("#3a2c22"), HEART = rgb("#c9a274"), RING = rgb("#9a7650"), DRY = rgb("#8f7a5a"), DRY_DK = rgb("#5e4c38");
const FERN = rgb("#3f7a32"), FERN_TIP = rgb("#7aa84a"), REED = rgb("#6f8a3e"), REED_DRY = rgb("#b5a26a"), CATTAIL = rgb("#5a3a22");
const ECHEV = rgb("#7fa08a"), ECHEV_TIP = rgb("#c77a8a"), CAP = rgb("#9a5a36"), CAP_RED = rgb("#b8322a"), GILL = rgb("#d8c8a8"), STEM = rgb("#ece0c8");

/** A leaf or blade: a strip through points [[x, y, z, half width]], facing `up` at each point, both sides. */
function strip(B, pts, up, colour) {
  const F = frames(pts.map((p) => [p[0], p[1], p[2]])), L = [], Rr = [];
  pts.forEach((p, i) => {
    const t = F[i].t, side = new THREE.Vector3().crossVectors(t, new THREE.Vector3(...up)).normalize(), k = i / (pts.length - 1);
    for (const [arr, s] of [[L, -1], [Rr, 1]]) arr.push([p[0] + side.x * p[3] * s, p[1] + side.y * p[3] * s, p[2] + side.z * p[3] * s, k]);
  });
  for (let face = 0; face < 2; face++) {
    const a = L.map((p) => B.v(p, [0, 0], colour(p[3], face), 0)), b = Rr.map((p) => B.v(p, [0, 0], colour(p[3], face), 0));
    for (let i = 0; i + 1 < pts.length; i++)
      if (face) (B.tri(a[i], a[i + 1], b[i]), B.tri(b[i], a[i + 1], b[i + 1]));
      else (B.tri(a[i], b[i], a[i + 1]), B.tri(b[i], b[i + 1], a[i + 1]));
  }
}

/** A plain round stem or branch through [[x, y, z, r]] (`sides` round), closed at its tip; colour(y, k along it). */
function stem(B, pts, sides, colour, { cap = true } = {}) {
  const F = frames(pts), rings = [];
  pts.forEach((p, i) => {
    const { u, w } = F[i], ring = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * TAU, d = [u.x * Math.cos(a) + w.x * Math.sin(a), u.y * Math.cos(a) + w.y * Math.sin(a), u.z * Math.cos(a) + w.z * Math.sin(a)];
      ring.push(B.v([p[0] + d[0] * p[3], p[1] + d[1] * p[3], p[2] + d[2] * p[3]], [0, 0], colour(p[1], i / (pts.length - 1), a), 0));
    }
    B.seam(ring[0], ring[sides]);
    rings.push(ring);
  });
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < sides; k++) (B.tri(rings[i][k], rings[i][k + 1], rings[i + 1][k]), B.tri(rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]));
  if (!cap) return;
  const last = pts[pts.length - 1], t = F[F.length - 1].t;
  const tip = B.v([last[0] + t.x * last[3], last[1] + t.y * last[3], last[2] + t.z * last[3]], [0, 0], colour(last[1], 1, 0), 0);
  for (let k = 0; k < sides; k++) B.tri(rings[rings.length - 1][k], rings[rings.length - 1][k + 1], tip);
}

/** A cut end's face (a log's or a stump's): rings of heartwood and growth rings out to the bark, facing `n`. */
function endGrain(B, at, n, r, seed) {
  const N = new THREE.Vector3(...n).normalize(), U = new THREE.Vector3(Math.abs(N.y) > 0.9 ? 1 : 0, Math.abs(N.y) > 0.9 ? 0 : 1, 0).cross(N).normalize(), W = new THREE.Vector3().crossVectors(N, U);
  const R = stream(seed), rings = [[B.v(at, [0, 0], HEART, 0)]];
  for (let j = 1; j <= 4; j++) {
    const ring = [], k = j / 4, c = j === 4 ? BARK_DK : mix3(HEART, RING, (j % 2) * 0.7 + R() * 0.2);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU, rr = r * k * (1 + (R() - 0.5) * 0.06);
      ring.push(B.v([at[0] + (U.x * Math.cos(a) + W.x * Math.sin(a)) * rr, at[1] + (U.y * Math.cos(a) + W.y * Math.sin(a)) * rr, at[2] + (U.z * Math.cos(a) + W.z * Math.sin(a)) * rr], [0, 0], c, 0));
    }
    rings.push(ring);
  }
  for (let i = 0; i < 12; i++) B.tri(rings[0][0], rings[1][i], rings[1][(i + 1) % 12]);
  for (let j = 1; j < 4; j++)
    for (let i = 0; i < 12; i++) {
      const a = rings[j][i], b = rings[j][(i + 1) % 12], c = rings[j + 1][i], d = rings[j + 1][(i + 1) % 12];
      B.tri(a, c, b);
      B.tri(b, c, d);
    }
}

/** Bark: ridged and darker in its grooves (`a` round the stem), greener where moss takes it. */
const barkOf = (base, moss = 0) => (y, k, a) => {
  const ridge = 0.78 + 0.22 * Math.abs(Math.sin(a * 5 + y * 3)), green = moss * smooth(0.3, 1, Math.cos(a - 1.6));
  return mix3(base, mix3(base, rgb("#4f6a2e"), 0.8), green).map((v) => v * ridge);
};

const PLANTS = {
  fern(B, R) {
    // fronds from the crown, rising and arching out; a pair of leaflets on each step, smaller toward the tip
    const n = 7 + Math.floor(R() * 3);
    for (let f = 0; f < n; f++) {
      const a = (f / n) * TAU + R() * 0.4, len = 0.55 + R() * 0.3, rise = 0.55 + R() * 0.25, pts = [];
      for (let i = 0; i <= 6; i++) {
        const k = i / 6, out = len * k, up = len * rise * Math.sin(k * Math.PI * 0.75) - len * 0.25 * k * k;
        pts.push([Math.cos(a) * out, 0.02 + up, Math.sin(a) * out, 0.006 * (1 - k) + 0.002]);
      }
      stem(B, pts, 3, () => FERN.map((v) => v * 0.7), { cap: false });
      for (let i = 1; i < 6; i++) {
        const k = i / 6, p = pts[i], q = pts[i + 1], t = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
        const side = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0)).normalize(), size = 0.13 * Math.sin(Math.PI * (0.15 + 0.85 * (1 - k))) + 0.02;
        for (const s of [-1, 1]) {
          const end = [p[0] + side.x * size * s + t.x * size * 0.35, p[1] - size * 0.15 + t.y * size * 0.3, p[2] + side.z * size * s + t.z * size * 0.35];
          strip(B, [[p[0], p[1], p[2], size * 0.16], [(p[0] + end[0]) / 2, (p[1] + end[1]) / 2 + 0.01, (p[2] + end[2]) / 2, size * 0.14], [...end, 0.004]], [0, 1, 0], (kk, face) => mix3(FERN, FERN_TIP, k * 0.7 + kk * 0.2).map((v) => v * (face ? 0.7 : 1)));
        }
      }
    }
  },
  reeds(B, R) {
    // blades in a clump, some bending over; a few cattails on stiff stalks
    for (let i = 0; i < 12; i++) {
      const a = R() * TAU, d = R() * 0.18, h = 0.7 + R() * 0.6, bend = (R() - 0.3) * 0.5, pts = [];
      for (let j = 0; j <= 5; j++) {
        const k = j / 5;
        pts.push([Math.cos(a) * (d + bend * k * k * h * 0.5), k * h, Math.sin(a) * (d + bend * k * k * h * 0.5), 0.018 * (1 - k * 0.85)]);
      }
      strip(B, pts, [Math.cos(a + 1.57), 0, Math.sin(a + 1.57)], (k, face) => mix3(REED, REED_DRY, k * 0.5 + (i % 4 === 0 ? 0.4 : 0)).map((v) => v * (face ? 0.75 : 1)));
    }
    for (let i = 0; i < 4; i++) {
      const a = R() * TAU, d = 0.05 + R() * 0.12, h = 1.0 + R() * 0.35, x = Math.cos(a) * d, z = Math.sin(a) * d;
      stem(B, [[x, 0, z, 0.008], [x * 1.1, h, z * 1.1, 0.006]], 4, () => REED.map((v) => v * 0.8), { cap: false });
      stem(B, [[x * 1.1, h, z * 1.1, 0.022], [x * 1.1, h + 0.08, z * 1.1, 0.026], [x * 1.1, h + 0.17, z * 1.1, 0.022], [x * 1.1, h + 0.24, z * 1.1, 0.004]], 6, () => CATTAIL);
    }
  },
  drybush(B, R) {
    // a tangle of bare twigs from a woody base: three orders of branching, thinner and paler out to the tips
    const branch = (at, dir, len, r, depth) => {
      const pts = [], D = new THREE.Vector3(...dir).normalize();
      for (let j = 0; j <= 2; j++) {
        const k = j / 2;
        pts.push([at[0] + D.x * len * k, at[1] + D.y * len * k + Math.sin(k * 2) * len * 0.05, at[2] + D.z * len * k, r * (1 - k * 0.6)]);
      }
      stem(B, pts, 4, (y, k) => mix3(DRY_DK, DRY, depth / 2 + k * 0.3), { cap: depth === 2 });
      if (depth === 2) return;
      const n = depth ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const t = 0.45 + R() * 0.45, from = [at[0] + D.x * len * t, at[1] + D.y * len * t, at[2] + D.z * len * t];
        const a = R() * TAU, nd = [D.x + Math.cos(a) * 0.8, Math.max(0.25, D.y + 0.2), D.z + Math.sin(a) * 0.8];
        branch(from, nd, len * (0.55 + R() * 0.2), r * 0.6, depth + 1);
      }
    };
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + R() * 0.5;
      branch([Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04], [Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6], 0.32 + R() * 0.15, 0.022, 0);
    }
  },
  succulent(B, R) {
    // a rosette: thick pointed leaves in a golden-angle spiral, cupped up, tipped pink, smaller toward the heart
    const n = 22;
    for (let i = n - 1; i >= 0; i--) {
      const k = i / n, a = i * 2.39996, len = 0.06 + 0.13 * k, up = 0.9 - k * 0.75, w = len * 0.42;
      const dir = [Math.cos(a) * (1 - up * 0.6), up, Math.sin(a) * (1 - up * 0.6)];
      const base = [Math.cos(a) * 0.015 * k, 0.03 + (1 - k) * 0.04, Math.sin(a) * 0.015 * k];
      const pts = [0, 0.35, 0.7, 1].map((t) => [base[0] + dir[0] * len * t, base[1] + dir[1] * len * t + Math.sin(t * Math.PI) * 0.01, base[2] + dir[2] * len * t, w * Math.sin(Math.PI * (0.25 + t * 0.75)) * (t < 1 ? 1 : 0.1)]);
      strip(B, pts, [-Math.cos(a) * up, 1 - up * 0.5, -Math.sin(a) * up], (kk, face) => mix3(ECHEV, ECHEV_TIP, smooth(0.7, 1, kk)).map((v) => v * (face ? 0.65 : 0.85 + 0.15 * k)));
    }
  },
  mushroom(B, R) {
    // a few caps on pale stems, gills underneath; one in five a red cap with white flecks (baked as paler blotches)
    const red = R() < 0.2;
    for (let m = 0; m < 3; m++) {
      const a = m * 2.1 + R(), d = m ? 0.12 + R() * 0.1 : 0, s = m ? 0.55 + R() * 0.3 : 1, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.16 * s, cr = 0.09 * s;
      stem(B, [[x, 0, z, 0.018 * s], [x, h * 0.6, z, 0.015 * s], [x, h, z, 0.013 * s]], 6, () => STEM, { cap: false });
      const rows = [];
      for (let j = 0; j <= 4; j++) {
        const v = j / 4, row = [], ph = v * Math.PI * 0.5;
        for (let i = 0; i <= 10; i++) {
          const t = (i / 10) * TAU, rr = cr * Math.cos(ph) * (1 + 0.06 * Math.sin(t * 3 + m)), fleck = red && hash3(i, j, m, 77) < 0.25;
          const c = red ? (fleck ? STEM : CAP_RED) : mix3(CAP, mix3(CAP, STEM, 0.5), (1 - v) * 0.3);
          row.push(B.v([x + Math.cos(t) * rr, h + Math.sin(ph) * cr * 0.6, z + Math.sin(t) * rr], [0, 0], c, 0));
        }
        B.seam(row[0], row[10]);
        rows.push(row);
      }
      for (let j = 0; j < 4; j++) for (let i = 0; i < 10; i++) (B.tri(rows[j][i], rows[j + 1][i], rows[j][i + 1]), B.tri(rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]));
      const under = B.v([x, h - 0.005, z], [0, 0], GILL.map((v) => v * 0.7), 0);
      for (let i = 0; i < 10; i++) B.tri(under, rows[0][i], rows[0][i + 1]);
    }
  },
  log(B, R) {
    // a fallen trunk along x, half sunk, its ends sawn, moss along the top
    const L = 1.7, r = 0.21, pts = [];
    for (let j = 0; j <= 6; j++) {
      const k = j / 6;
      pts.push([-L / 2 + L * k, r * 0.8 + Math.sin(k * 3) * 0.02, Math.sin(k * 5) * 0.03, r * (1.05 - k * 0.15)]);
    }
    stem(B, pts, 10, (y, k, a) => mix3(BARK, rgb("#4f6a2e"), smooth(0.06, 0.19, y - r * 0.8) * 0.85).map((v) => v * (0.75 + 0.25 * Math.abs(Math.sin(a * 6 + k * 9)))), { cap: false });
    endGrain(B, [-L / 2, r * 0.8, 0], [-1, 0, 0], r * 1.05, 3);
    endGrain(B, [L / 2, r * 0.8 + Math.sin(3) * 0.02, Math.sin(5) * 0.03], [1, 0, 0], r * 0.9, 4);
  },
  stump(B, R) {
    // a sawn stump: its root flare in four buttresses, ridged bark, the rings on top
    const h = 0.42, pts = [];
    for (let j = 0; j <= 5; j++) {
      const k = j / 5;
      pts.push([0, -0.05 + (h + 0.05) * k, 0, 0.3 * (1 + 0.5 * (1 - k) ** 3)]);
    }
    stem(B, pts, 12, (y, k, a) => barkOf(BARK, 0.6)(y, k, a).map((v) => v * (0.7 + 0.3 * k) * (1 + 0.25 * Math.max(0, Math.cos(a * 4)) * (1 - k))), { cap: false });
    endGrain(B, [0, h, 0], [0, 1, 0], 0.3, 5);
  },
  deadtree(B, R) {
    // a bare snag: a leaning trunk, its bark weathered grey, a few broken limbs reaching up
    const trunk = [];
    for (let j = 0; j <= 6; j++) {
      const k = j / 6;
      trunk.push([Math.sin(k * 1.8) * 0.18, k * 2.4, Math.cos(k * 2.2) * 0.06 - 0.06, 0.17 * (1 - k * 0.7)]);
    }
    const grey = mix3(BARK, rgb("#8a8580"), 0.6);
    stem(B, trunk, 7, barkOf(grey), { cap: true });
    for (let i = 0; i < 4; i++) {
      const at = trunk[2 + i], a = i * 2.3 + R(), len = 0.7 - i * 0.1, pts = [];
      for (let j = 0; j <= 3; j++) {
        const k = j / 3;
        pts.push([at[0] + Math.cos(a) * len * k, at[1] + len * k * (0.6 + k * 0.4), at[2] + Math.sin(a) * len * k, at[3] * 0.45 * (1 - k * 0.75)]);
      }
      stem(B, pts, 5, barkOf(grey), { cap: true });
    }
  },
};

/** A small plant or a piece of wood for the Sendlands' kit (bakedNature's way): PLANTS' kinds. */
export function bakedPlant(kind, seed = 1) {
  const key = `plant|${kind}|${seed}`;
  if (bakedCache.has(key)) return bakedCache.get(key);
  const B = builder();
  PLANTS[kind](B, stream(seed * 7919 + kind.length));
  const n = B.geometry().toNonIndexed();
  const out = { pos: n.attributes.position.array, nrm: n.attributes.normal.array, col: n.attributes.color.array };
  bakedCache.set(key, out);
  return out;
}
export const PLANT_KINDS = Object.keys(PLANTS);
