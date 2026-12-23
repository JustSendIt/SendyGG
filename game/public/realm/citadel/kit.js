// The Sendlands' art kit (SPEC.md "C. The land and art"): a fast batch for the toy-finish geometry, and the builders
// for every prop, site and Citadel building art.js lays out. All original: chunky primitives in Sendy's palette
// (lilac and plum stone, neon trim), the Kingdom's own landmark models baked to vertex colours where one fits.
//
//   const b = new Batch();  b.at(x, z, ry, s);  b.put('toon', 'box', '#hex', x, y, z, sx, sy, sz, rx, ry, rz);
//   b.flush(group, MATS)    one mesh per material kind (toon, flat, gem, glow)
//   b.geometry('toon')      the merged geometry of one kind (an instanced prop's shape)
//   BUILD[k](b, rand)       a prop at the batch's origin (front +z); SITE[kind](b, site, opts); CITADEL.*(b, ...)
import * as THREE from 'three';
import { bakedNature, bakedPlant } from '../../js/meta/nature.js';
import { folkColors, folkSoup } from '../../js/meta/folk.js';
const WHITE_C = new THREE.Color(1, 1, 1);

/* ---------- primitives: non-indexed, so a put() is a straight copy ---------- */
const raw = {
  box: new THREE.BoxGeometry(1, 1, 1), sph: new THREE.SphereGeometry(1, 12, 8), cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  cyl6: new THREE.CylinderGeometry(1, 1, 1, 6), trunk: new THREE.CylinderGeometry(0.7, 1, 1, 7), cone: new THREE.ConeGeometry(1, 1, 9),
  cone6: new THREE.ConeGeometry(1, 1, 6), pyr: new THREE.ConeGeometry(1, 1, 4), dod: new THREE.DodecahedronGeometry(1, 0),
  ico: new THREE.IcosahedronGeometry(1, 0), oct: new THREE.OctahedronGeometry(1, 0), tor: new THREE.TorusGeometry(1, 0.22, 6, 18),
  ring: new THREE.TorusGeometry(1, 0.08, 4, 32), half: new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  panel: new THREE.PlaneGeometry(1, 1), arch: new THREE.TorusGeometry(1, 0.18, 6, 14, Math.PI),
  star: new THREE.ShapeGeometry(new THREE.Shape(Array.from({ length: 10 }, (_, i) => new THREE.Vector2(Math.sin(i * Math.PI / 5) * (i % 2 ? 0.45 : 1), Math.cos(i * Math.PI / 5) * (i % 2 ? 0.45 : 1))))), // (a five-pointed star facing +z)
  thinring: new THREE.TorusGeometry(1, 0.01, 4, 128), // (a neon line round something big: the Citadel's plaza, the Flame's dais)
};
export const PRIM = {};
for (const [k, g] of Object.entries(raw)) {
  const n = g.index ? g.toNonIndexed() : g;
  PRIM[k] = { pos: n.attributes.position.array, nrm: n.attributes.normal.array, uv: n.attributes.uv?.array };
}

/* ---------- Sendy's tone: greys lean lilac and plum, colours get more punch (as the realm's own props) ---------- */
const TONES = new Map(), HSL = {};
let earthy = false;
/** The Sendlands' own colors (js/meta/land/sendlands-install.js, before anything is built): what was lilac is cut stone, its roofs slate, its boards walnut. */
export function naturalTones(on = true) { earthy = on; TONES.clear(); }
export function tone(color) {
  let c = TONES.get(color);
  if (c) return c;
  if (color[0] === '=') { // (as it is: the house style's plaster, stone and gilt, js/meta/land/house-shell.js)
    TONES.set(color, c = new THREE.Color(color.slice(1)));
    return c;
  }
  c = new THREE.Color(color);
  c.getHSL(HSL);
  if (earthy) {
    const lilac = HSL.h > 0.64 && HSL.h < 0.83 && HSL.s < 0.62;
    if (lilac && HSL.l > 0.45) c.setHSL(0.105, 0.2, HSL.l * 0.92); // (stone)
    else if (lilac && HSL.l > 0.29) c.setHSL(0.44, 0.13, HSL.l * 0.82); // (slate)
    else if (lilac) c.setHSL(0.075, 0.42, HSL.l * 0.8); // (walnut)
    else c.setHSL(HSL.h, HSL.s * 0.84, HSL.l * 0.95); // (a dye, not a light)
    TONES.set(color, c);
    return c;
  }
  if (HSL.s < 0.25 && HSL.l > 0.08 && HSL.l < 0.92) c.setHSL(0.73, 0.2 + HSL.s, HSL.l);
  else c.setHSL(HSL.h, Math.min(1, HSL.s * 1.15), HSL.l);
  TONES.set(color, c);
  return c;
}

/* ---------- the batch ---------- */
class Buf {
  constructor() { this.p = new Float32Array(3 * 4096); this.n = new Float32Array(3 * 4096); this.c = new Float32Array(3 * 4096); this.len = 0; }
  grow(k) {
    if (this.len + k <= this.p.length) return;
    let s = this.p.length * 2;
    while (s < this.len + k) s *= 2;
    for (const f of ['p', 'n', 'c']) { const a = new Float32Array(s); a.set(this[f]); this[f] = a; }
  }
}
const M = new THREE.Matrix4(), NM = new THREE.Matrix3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
export class Batch {
  constructor() { this.bufs = {}; this.base = new THREE.Matrix4(); }
  /** Every following put() is relative to this spot (tile x, z), turn ry, scale s, height y. */
  at(x, z, ry = 0, s = 1, y = 0) { this.base.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), S.set(s, s, s)); return this; }
  put(kind, prim, color, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
    M.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz)).premultiply(this.base);
    const c = typeof color === 'string' ? tone(color) : color;
    // 'flat' is the low-poly look: the same material as 'toon', with each face's own normal baked in (one draw call less)
    if (kind === 'flat') this.raw('toon', PRIM[prim], M, c, true); else this.raw(kind, PRIM[prim], M, c);
  }
  /** Appends positions/normals (a PRIM or a baked part) under matrix m in colour c (times its own colours, `col`, if it
   *  has them: js/meta/nature.js's shapes); faceted: per-face normals. */
  raw(kind, { pos, nrm, col }, m, c, faceted = false) {
    const b = (this.bufs[kind] ||= new Buf()), k = pos.length, e = m.elements;
    NM.getNormalMatrix(m);
    const ne = NM.elements;
    b.grow(k);
    const P = b.p, N = b.n, C = b.c, o0 = b.len;
    for (let i = 0, o = o0; i < k; i += 3, o += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      P[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (col) { C[o] = c.r * col[i]; C[o + 1] = c.g * col[i + 1]; C[o + 2] = c.b * col[i + 2]; } else { C[o] = c.r; C[o + 1] = c.g; C[o + 2] = c.b; }
      if (faceted) continue;
      const nx = nrm[i], ny = nrm[i + 1], nz = nrm[i + 2];
      const a = ne[0] * nx + ne[3] * ny + ne[6] * nz, bb = ne[1] * nx + ne[4] * ny + ne[7] * nz, cc = ne[2] * nx + ne[5] * ny + ne[8] * nz;
      const l = Math.hypot(a, bb, cc) || 1;
      N[o] = a / l; N[o + 1] = bb / l; N[o + 2] = cc / l;
    }
    if (faceted) for (let o = o0; o < o0 + k; o += 9) {
      const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (let j = 0; j < 9; j += 3) { N[o + j] = nx; N[o + j + 1] = ny; N[o + j + 2] = nz; }
    }
    b.len += k;
  }
  empty() { return !Object.values(this.bufs).some((b) => b.len); }
  geometry(kind) {
    const b = this.bufs[kind];
    if (!b || !b.len) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(b.p.slice(0, b.len), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(b.n.slice(0, b.len), 3));
    g.setAttribute('color', new THREE.BufferAttribute(b.c.slice(0, b.len), 3));
    g.computeBoundingSphere();
    return g;
  }
  /** One mesh per material kind into `group`; shadows from everything but the glow. */
  flush(group, mats, { shadow = true } = {}) {
    for (const kind of Object.keys(this.bufs)) {
      const g = this.geometry(kind);
      if (!g) continue;
      const m = new THREE.Mesh(g, mats[kind]);
      m.castShadow = shadow && kind !== 'glow' && kind !== 'water';
      m.receiveShadow = kind !== 'glow';
      m.matrixAutoUpdate = false;
      group.add(m);
    }
    this.bufs = {};
    return group;
  }
}

/** A loaded glTF scene baked into parts { pos, nrm, color, glow } at its own transforms (for Batch.raw). */
export function bakeModel(scene) {
  scene.updateMatrixWorld(true);
  const out = [];
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const m = [o.material].flat()[0] || {}, glow = /^Neon_/i.test(m.name || '') || m.isMeshBasicMaterial;
    const col = (m.color ? m.color.clone() : new THREE.Color('#ffffff'));
    if (glow && m.emissive && m.emissive.getHex()) col.copy(m.emissive).multiplyScalar(1.1); // neon, but not blinding
    out.push({ pos: g.attributes.position.array, nrm: g.attributes.normal.array, color: col, glow, matrix: o.matrixWorld.clone() });
  });
  return out;
}
/** Adds baked parts to the batch, fitted: scale k, then at the batch's base. */
export function putBaked(b, parts, k, y0 = 0) {
  const fit = new THREE.Matrix4().makeScale(k, k, k).premultiply(new THREE.Matrix4().makeTranslation(0, y0, 0));
  for (const p of parts) b.raw(p.glow ? 'glow' : 'toon', p, p.matrix.clone().premultiply(fit).premultiply(b.base), p.color);
}

/* ---------- the palette ---------- */
export const C = {
  stone: '#b7a8d8', stoneDk: '#8a7ab8', plum: '#5a3a7a', plumDk: '#3a2458', lilac: '#d8c8f0', cream: '#fff4dc', trim: '#c8ff2e',
  magenta: '#ff2bd6', cyan: '#00e5ff', gold: '#ffb340', wood: '#b0703e', woodDk: '#7a4428', ink: '#241a3a', white: '#f4f6f0',
};
export const REGION_TINT = { // tents, edge peaks and the full map's region colours
  citadel: '#d8c8f0', whisperwood: '#3f8a4a', lakes: '#3a9ad8', meadows: '#8ad43a', hashrock: '#8f86c8', gorge: '#d0703a', ruins: '#8a7a8e',
  dunes: '#e8c070', spires: '#3aa8c8', peaks: '#5a4a58', mire: '#6a7a3a', reef: '#3ad0c8', void: '#6a3ab8',
};

/* ---------- natural forms: js/meta/nature.js's rocks, plants and wood, their colours baked in ---------- */
const WHITE = new THREE.Color(1, 1, 1);
// the land's stones: a lilac-grey granite (Sendy's tone), red sandstone, dune sandstone, snow-capped basalt, reef rock
const STONE = { rock: '#9d97ab', rock2: '#686276', moss: '#4f7a3a', mossAmt: 0.35, lichen: 0.3, lichenCol: '#c9cdb0', strata: 0.2 };
const RED = { rock: '#c47652', rock2: '#86402e', lichen: 0.05, lichenCol: '#d8a040', varnish: 0.5, strata: 0.9 };
const DUNE = { rock: '#d2a774', rock2: '#9c7448', varnish: 0.2, strata: 0.7 };
const BASALT = { rock: '#4a4650', rock2: '#2a2830', moss: '#f4f2ff', mossAmt: 0.9, strata: 0.1 };
const REEF = { rock: '#5a7488', rock2: '#36485a', moss: '#d88aa8', mossAmt: 0.5, lichen: 0.4, lichenCol: '#e8e0c8', strata: 0.2 };
/** A natural shape (nature.js's { pos, nrm, col }) at (x, y, z) in the batch, scale s (sy up), turn ry. */
function natural(b, part, x, y, z, s, sy = s, ry = 0) {
  M.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), S.set(s, sy, s)).premultiply(b.base);
  b.raw('toon', part, M, WHITE);
}
const rock = (b, form, look, seed, ...at) => natural(b, bakedNature(form, look, seed), ...at);
const plant = (b, kind, seed, ...at) => natural(b, bakedPlant(kind, seed), ...at);

/* ---------- props (origin at the foot, front +z, scale 1; `r` is a 0..1 seed for small variety) ---------- */
export const BUILD = {
  pine(b, r) {
    b.put('toon', 'trunk', '#6a3a26', 0, 0.6, 0, 0.22, 1.2, 0.22);
    b.put('flat', 'cone', '#1f8a5a', 0, 1.9, 0, 1.25, 2.4, 1.25);
    b.put('flat', 'cone', '#2aa86a', 0, 3.0, 0, 0.95, 2.0, 0.95);
    b.put('flat', 'cone', '#3cc47a', 0, 3.9, 0, 0.6, 1.5, 0.6);
  },
  oak(b) {
    b.put('toon', 'trunk', '#6a3a24', 0, 1.0, 0, 0.32, 2.0, 0.32);
    b.put('flat', 'ico', '#2f9a46', 0, 2.8, 0, 1.5, 1.2, 1.5);
    b.put('flat', 'ico', '#3cb050', 0.7, 3.3, -0.2, 0.95);
    b.put('flat', 'ico', '#23803a', -0.75, 2.7, 0.35, 1.0);
  },
  glowtree(b) { // Whisperwood's lantern trees: violet bark, a canopy hung with cyan lights
    b.put('toon', 'trunk', '#4a2a6a', 0, 1.1, 0, 0.26, 2.2, 0.26);
    b.put('flat', 'ico', '#3a2a8a', 0, 2.9, 0, 1.3, 1.0, 1.3);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; b.put('glow', 'sph', '#5affe8', Math.cos(a) * 1.05, 2.35, Math.sin(a) * 1.05, 0.13); }
  },
  fern(b) { plant(b, 'fern', 1, 0, 0, 0, 1); },
  mushroom(b) { plant(b, 'mushroom', 2, 0, 0, 0, 1.4); },
  log(b) { plant(b, 'log', 1, 0, -0.04, 0, 1); },
  stone(b) { rock(b, 'boulder', STONE, 2, 0, 0, 0, 0.4, 0.5); },
  willow(b) {
    b.put('toon', 'trunk', '#5a3a28', 0, 1.2, 0, 0.3, 2.4, 0.3);
    b.put('flat', 'half', '#5ab84a', 0, 2.5, 0, 1.6, 1.3, 1.6);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; b.put('flat', 'cone6', '#4aa83e', Math.cos(a) * 1.35, 1.75, Math.sin(a) * 1.35, 0.28, 1.6, 0.28, Math.PI); }
  },
  round(b) {
    b.put('toon', 'trunk', '#8a4a2c', 0, 0.9, 0, 0.26, 1.8, 0.26);
    b.put('toon', 'sph', '#46bb3c', 0, 2.5, 0, 1.2, 1.05, 1.2);
    b.put('toon', 'sph', '#5ad048', 0.5, 3.0, 0.3, 0.75);
    b.put('toon', 'sph', '#38a636', -0.55, 2.3, -0.3, 0.85);
  },
  reeds(b) { plant(b, 'reeds', 1, 0, 0, 0, 1); },
  lily(b) { b.put('toon', 'cyl', '#3aa848', 0, 0.02, 0, 0.42, 0.02, 0.42); b.put('toon', 'cyl', '#2a8a3a', 0.6, 0.02, 0.3, 0.3, 0.02, 0.3); b.put('glow', 'sph', '#ff9ad8', 0.05, 0.1, 0, 0.1, 0.07, 0.1); },
  flowers(b) {
    const cols = ['#ff6ad5', '#ffd23a', '#5ab4ff', '#ffffff', '#ff8a3d'];
    for (let k = 0; k < 6; k++) { const a = k * 1.9, d = 0.15 + (k % 3) * 0.17, h = 0.22 + (k % 2) * 0.12; b.put('toon', 'cyl6', '#2f8a2a', Math.cos(a) * d, h / 2, Math.sin(a) * d, 0.018, h, 0.018); b.put('toon', 'sph', cols[k % 5], Math.cos(a) * d, h + 0.04, Math.sin(a) * d, 0.07); }
  },
  wheat(b) { for (let k = 0; k < 7; k++) { const x = ((k % 3) - 1) * 0.28, z = (Math.floor(k / 3) - 1) * 0.28; b.put('flat', 'cyl6', '#c8a040', x, 0.3, z, 0.02, 0.6, 0.02); b.put('flat', 'cone6', '#f0d060', x, 0.68, z, 0.06, 0.22, 0.06); } },
  hay(b) { b.put('toon', 'cyl', '#e8c860', 0, 0.42, 0, 0.55, 0.9, 0.55, 0, 0, Math.PI / 2); b.put('toon', 'cyl', '#c8a040', 0, 0.42, 0, 0.56, 0.08, 0.56, 0, 0, Math.PI / 2); },
  scarecrow(b) {
    b.put('toon', 'cyl6', C.woodDk, 0, 0.8, 0, 0.05, 1.6, 0.05); b.put('toon', 'cyl6', C.woodDk, 0, 1.25, 0, 0.04, 1.1, 0.04, 0, 0, Math.PI / 2);
    b.put('toon', 'box', '#c8383a', 0, 1.15, 0, 0.5, 0.5, 0.22); b.put('toon', 'sph', '#e8c860', 0, 1.6, 0, 0.18); b.put('flat', 'cone', '#8a5a2a', 0, 1.82, 0, 0.3, 0.18, 0.3);
  },
  crystal(b) { // Hashrock's outcrops: a rock foot with hash-glass spikes
    b.put('flat', 'dod', '#6a5aa8', 0, 0.15, 0, 0.55, 0.3, 0.5);
    b.put('gem', 'oct', '#7ac8ff', 0, 0.9, 0, 0.28, 1.0, 0.28, 0.05, 0.3, 0.08);
    b.put('gem', 'oct', '#a08aff', 0.32, 0.55, 0.1, 0.18, 0.65, 0.18, 0.2, 0, -0.4);
    b.put('gem', 'oct', '#8ad8ff', -0.3, 0.5, -0.06, 0.16, 0.6, 0.16, -0.12, 0, 0.45);
  },
  boulder(b) { rock(b, 'boulder', STONE, 1, 0, 0, 0, 0.85, 1.2); rock(b, 'pebbles', STONE, 3, 0.6, 0, 0.35, 0.7); },
  rock(b) { rock(b, 'boulder', STONE, 7, 0, 0, 0, 1, 1.3); }, // (the Universe's own rock, in the land: scenery.js)
  rockspire(b) { rock(b, 'outcrop', STONE, 5, 0, 0, 0, 1.8, 4.4); rock(b, 'boulder', STONE, 6, 0.75, 0, 0.45, 0.7, 0.9); },
  pebbles(b) { rock(b, 'pebbles', STONE, 4, 0, 0, 0, 1); },
  minecart(b) {
    b.put('toon', 'box', '#6a5a7a', 0, 0.45, 0, 0.9, 0.5, 0.6); b.put('toon', 'box', '#4a3a5a', 0, 0.72, 0, 0.95, 0.06, 0.65);
    for (const x of [-0.3, 0.3]) for (const z of [-0.32, 0.32]) b.put('toon', 'cyl', '#2a2030', x, 0.18, z, 0.16, 0.06, 0.16, Math.PI / 2);
    for (let k = 0; k < 3; k++) b.put('gem', 'oct', '#7ac8ff', -0.2 + k * 0.2, 0.78, 0, 0.12, 0.22, 0.12);
  },
  mesa(b) { rock(b, 'mesa', RED, 1, 0, 0, 0, 2.75, 4.4); }, // Bridgewater Gorge's red stacks, bedded like the canyon walls
  redrock(b) { rock(b, 'outcrop', RED, 2, 0, 0, 0, 0.85, 0.75); rock(b, 'pebbles', RED, 3, 0.45, 0, -0.3, 0.6); },
  drybush(b) { plant(b, 'drybush', 1, 0, 0, 0, 1); },
  cliff(b) { rock(b, 'outcrop', RED, 4, 0, 0, 0, 1.2, 1.1); rock(b, 'slab', RED, 5, -0.35, 0, 0.4, 0.6, 0.7); }, // the gorge's rim: jagged red rock breaking off
  column(b) {
    b.put('toon', 'box', '#9a90a8', 0, 0.15, 0, 0.9, 0.3, 0.9);
    b.put('toon', 'cyl', '#c8c0d4', 0, 1.6, 0, 0.32, 2.6, 0.32);
    b.put('toon', 'box', '#b0a8bc', 0, 3.0, 0, 0.85, 0.22, 0.85);
  },
  brokencolumn(b) {
    b.put('toon', 'box', '#9a90a8', 0, 0.15, 0, 0.9, 0.3, 0.9);
    b.put('toon', 'cyl', '#c8c0d4', 0, 0.85, 0, 0.32, 1.1, 0.32, 0.08, 0, 0.05);
    b.put('toon', 'cyl', '#b8b0c4', 0.9, 0.25, 0.2, 0.3, 1.0, 0.3, 0, 0.4, Math.PI / 2);
  },
  ruinwall(b) {
    b.put('flat', 'box', '#8a7e94', 0, 0.8, 0, 2.2, 1.6, 0.5);
    b.put('flat', 'box', '#9a8ea4', -0.6, 1.9, 0, 1.0, 0.6, 0.5);
    b.put('flat', 'box', '#7a6e84', 1.3, 0.2, 0.4, 0.5, 0.4, 0.4, 0.2, 0.3, 0.1);
    b.put('glow', 'box', '#ff4a8a', 0.4, 1.1, 0.26, 0.5, 0.06, 0.02); // a scar where the Noise broke it
  },
  ruintower(b) {
    b.put('flat', 'cyl6', '#8a7e94', 0, 2.2, 0, 1.6, 4.4, 1.6);
    b.put('flat', 'cyl6', '#9a8ea4', 0.3, 5.0, 0, 1.2, 1.2, 1.3, 0.1, 0, 0.12);
    b.put('toon', 'box', '#2a1a3a', 0, 2.8, 1.5, 0.5, 0.9, 0.2);
    b.put('flat', 'dod', '#7a6e84', 1.9, 0.3, 0.8, 0.5);
  },
  rubble(b) { for (let k = 0; k < 4; k++) b.put('flat', 'box', k % 2 ? '#8a7e94' : '#a89cb4', Math.cos(k * 1.7) * 0.35, 0.08, Math.sin(k * 1.7) * 0.35, 0.28, 0.16, 0.22, 0.2 * k, k, 0.1); },
  deadtree(b) { plant(b, 'deadtree', 1, 0, 0, 0, 1); },
  dune(b) { b.put('toon', 'half', '#e0b468', 0, 0, 0, 2.6, 1.1, 1.6); b.put('toon', 'half', '#ecc47a', 1.2, 0, 0.5, 1.5, 0.75, 1.1); b.put('toon', 'half', '#d8a85c', -1.3, 0, -0.3, 1.2, 0.6, 0.9); },
  succulent(b) { plant(b, 'succulent', 1, 0, 0, 0, 2.2); plant(b, 'succulent', 2, 0.32, 0, 0.18, 1.4); },
  sandarch(b) { // Mirage Dunes' wind-cut arches: two legs and a bridge of sandstone you walk under
    for (const s of [-1, 1]) b.put('flat', 'cyl6', '#d8a060', s * 1.6, 1.3, 0, 0.55, 2.6, 0.6);
    b.put('flat', 'box', '#e0b070', 0, 2.75, 0, 4.2, 0.6, 0.9, 0, 0, 0.04);
  },
  bones(b) { b.put('toon', 'sph', '#f4ecdc', 0, 0.15, 0, 0.26, 0.18, 0.2); for (let k = 0; k < 4; k++) b.put('toon', 'cyl6', '#efe4d0', 0.45, 0.12, -0.3 + k * 0.2, 0.03, 0.5, 0.03, 0, 0, 1.2); },
  dunerock(b) { rock(b, 'slab', DUNE, 1, 0, 0, 0, 0.8, 2); rock(b, 'boulder', DUNE, 2, -0.45, 0, 0.35, 0.4, 0.45); },
  spire(b) { // the Ledger Spires: validator obelisks banded with neon, one band per block
    b.put('toon', 'box', '#2a3a5a', 0, 0.2, 0, 1.3, 0.4, 1.3);
    b.put('flat', 'cyl6', '#3a5a8a', 0, 2.8, 0, 0.5, 5.2, 0.5);
    for (let k = 0; k < 4; k++) b.put('glow', 'cyl6', k % 2 ? '#5affc8' : '#00e5ff', 0, 1.2 + k * 1.2, 0, 0.53, 0.12, 0.53);
    b.put('gem', 'oct', '#5affc8', 0, 5.9, 0, 0.35, 0.8, 0.35);
  },
  shard(b) { b.put('gem', 'oct', '#5ae0ff', 0, 0.35, 0, 0.14, 0.42, 0.14, 0.2, 0, 0.1); b.put('gem', 'oct', '#9a7aff', 0.2, 0.22, 0.1, 0.09, 0.26, 0.09, -0.3); },
  mountain(b) { // Greed Peaks: tall basalt with snow on its head and a lava seam
    b.put('flat', 'cone6', '#4a3e4a', 0, 4.5, 0, 4.2, 9, 4.2);
    b.put('flat', 'cone6', '#5a4e5a', 1.8, 2.6, 1.2, 2.4, 5.2, 2.4);
    b.put('flat', 'cone6', '#f4f2ff', 0, 7.6, 0, 1.75, 2.8, 1.75, 0, 0.5, 0);
    b.put('glow', 'box', '#ff6a1a', 0.8, 1.4, 3.2, 0.25, 2.2, 0.08, 0, -0.3, 0.2);
  },
  edgepeak(b) { // the ring of mountains where the land ends (instance colour tints it by region)
    b.put('flat', 'cone6', '#8a80a8', 0, 6, 0, 6.5, 12, 6.5);
    b.put('flat', 'cone6', '#a49ac0', 3, 3.5, 2, 3.6, 7, 3.6);
    b.put('flat', 'cone6', '#f4f2ff', 0, 10.6, 0, 2.2, 2.8, 2.2);
  },
  obsidian(b) { b.put('flat', 'oct', '#1a1424', 0, 0.5, 0, 0.3, 0.9, 0.25, 0.2, 0, 0.15); b.put('flat', 'oct', '#2a2034', 0.3, 0.3, 0.1, 0.18, 0.55, 0.15, -0.3); b.put('glow', 'box', '#ff6a1a', 0, 0.05, 0, 0.6, 0.02, 0.06); },
  darkrock(b) { rock(b, 'boulder', BASALT, 1, 0, 0, 0, 0.85, 1.2); }, // (its "moss" is the snow on its top and north side)
  snowpine(b) { b.put('toon', 'trunk', '#4a2a22', 0, 0.5, 0, 0.2, 1.0, 0.2); b.put('flat', 'cone', '#2a6a5a', 0, 1.8, 0, 1.0, 2.4, 1.0); b.put('flat', 'cone', '#f4f2ff', 0, 2.55, 0, 0.6, 1.2, 0.6); },
  vent(b) { b.put('flat', 'cone6', '#2a2030', 0, 0.3, 0, 0.6, 0.6, 0.6); b.put('glow', 'cyl', '#ff8a2a', 0, 0.62, 0, 0.22, 0.04, 0.22); b.put('glow', 'sph', '#ffd23a', 0, 0.75, 0, 0.12); },
  bogtree(b) { // The Fomo Mire: knotted trunks, drooping moss, a sickly glow
    b.put('toon', 'trunk', '#3a3428', 0, 1.0, 0, 0.3, 2.0, 0.3, 0.12, 0, 0.1);
    b.put('toon', 'cyl6', '#3a3428', 0.5, 1.9, 0, 0.09, 1.2, 0.09, 0, 0, -0.9);
    b.put('flat', 'ico', '#4a5a2a', 0.2, 2.6, 0, 1.2, 0.7, 1.2);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; b.put('flat', 'cone6', '#5a6a3a', 0.2 + Math.cos(a) * 0.9, 1.9, Math.sin(a) * 0.9, 0.12, 1.1, 0.12, Math.PI); }
    b.put('glow', 'sph', '#c8ff2e', -0.4, 2.2, 0.5, 0.08);
  },
  glowshroom(b) { [[0, 0, 1], [0.25, 0.1, 0.65]].forEach(([x, z, k]) => { b.put('toon', 'cyl', '#d8f0e8', x, 0.18 * k, z, 0.05 * k, 0.36 * k, 0.05 * k); b.put('glow', 'half', '#5affc8', x, 0.34 * k, z, 0.2 * k, 0.14 * k, 0.2 * k); }); },
  stump(b) { plant(b, 'stump', 1, 0, 0, 0, 1); },
  palm(b) { // a neon palm: a curved trunk of rings, fronds, coconuts
    for (let k = 0; k < 6; k++) b.put('toon', 'cyl', k % 2 ? '#a86a3a' : '#8a5a32', 0.07 * k * k * 0.18, 0.3 + k * 0.5, 0, 0.17 - k * 0.012, 0.5, 0.17 - k * 0.012, 0, 0, -0.06 * k);
    const tx = 0.65, ty = 3.2;
    for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; b.put('flat', 'cone6', k % 2 ? '#3fcf4a' : '#2fb040', tx + Math.cos(a) * 0.7, ty - 0.2, Math.sin(a) * 0.7, 0.22, 1.5, 0.08, Math.sin(a) * 1.3, 0, -Math.cos(a) * 1.3); }
    b.put('toon', 'sph', '#6a3a1a', tx, ty - 0.25, 0.12, 0.14); b.put('glow', 'sph', '#c8ff2e', tx, ty + 0.1, 0, 0.08);
  },
  coral(b) {
    for (let k = 0; k < 4; k++) { const a = k * 1.6; b.put('glow', 'cyl6', '#ffffff', Math.cos(a) * 0.15, 0.1 + 0.1 * k, Math.sin(a) * 0.15, 0.05, 0.4, 0.05, Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5); }
    b.put('flat', 'dod', '#f0e0f0', 0, 0.05, 0, 0.24, 0.12, 0.24);
  },
  reefrock(b) { rock(b, 'boulder', REEF, 1, 0, -0.08, 0, 0.9, 0.9); },
  shell(b) { b.put('toon', 'half', '#ffd0e0', 0, 0, 0, 0.16, 0.1, 0.13); b.put('toon', 'cone6', '#ffe8f0', 0.25, 0.06, 0.1, 0.07, 0.16, 0.07, 0, 0, 1.4); },
  voidrock(b) { // The Void Edge: shards of ground that forgot to stay down (they float, bob-free, over the dark)
    b.put('flat', 'dod', '#2a1a4a', 0, 2.6, 0, 0.7, 0.4, 0.62);
    b.put('flat', 'cone6', '#1a1030', 0, 2.0, 0, 0.55, 0.8, 0.55, Math.PI);
    b.put('glow', 'oct', '#b45aff', 0.3, 2.95, 0.1, 0.08, 0.2, 0.08);
  },
  obelisk(b) { b.put('flat', 'pyr', '#1a1030', 0, 2.2, 0, 0.7, 4.4, 0.7, 0, Math.PI / 4); b.put('glow', 'box', '#ff2bd6', 0, 2.0, 0.36, 0.08, 2.4, 0.04); b.put('gem', 'oct', '#c06aff', 0, 4.8, 0, 0.25, 0.5, 0.25); },
  riftshard(b) { b.put('glow', 'oct', '#b45aff', 0, 0.4, 0, 0.12, 0.6, 0.12, 0.3, 0, 0.2); b.put('glow', 'oct', '#ff2bd6', 0.25, 0.2, 0.1, 0.07, 0.35, 0.07, -0.4); },
  darkcrystal(b) { b.put('flat', 'dod', '#2a1a3a', 0, 0.12, 0, 0.45, 0.24, 0.4); b.put('gem', 'oct', '#9a4aff', 0, 0.8, 0, 0.22, 0.85, 0.22, 0.1); b.put('gem', 'oct', '#ff2bd6', 0.25, 0.45, 0.1, 0.13, 0.5, 0.13, 0.2, 0, -0.4); },
  windmill(b) {
    b.put('toon', 'cyl6', '#f4ecdc', 0, 2.0, 0, 1.05, 4.0, 1.15);
    b.put('flat', 'cone6', '#c8383a', 0, 4.6, 0, 1.35, 1.3, 1.35);
    b.put('toon', 'box', '#7a4428', 0, 0.7, 1.08, 0.6, 1.3, 0.1);
    b.put('toon', 'cyl', '#5a3a22', 0, 3.6, 1.2, 0.12, 0.4, 0.12, Math.PI / 2);
    for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.3; b.put('toon', 'box', '#e8d8b0', Math.cos(a) * 1.25, 3.6 + Math.sin(a) * 1.25, 1.38, 0.5, 2.4, 0.04, 0, 0, a - Math.PI / 2); }
  },
  tent(b) { // a camp's tent: the instance color is the region's
    b.put('flat', 'pyr', '#e8e0f0', 0, 0.75, 0, 1.15, 1.5, 1.0, 0, Math.PI / 4);
    b.put('toon', 'box', '#3a2458', 0, 0.45, 0.62, 0.42, 0.85, 0.04);
    b.put('toon', 'cyl6', C.woodDk, 0, 1.6, 0, 0.04, 0.5, 0.04);
  },
};
// props that use Sendy's own models (baked from the manifest in art.js), and their size in tiles
export const SENDY_PROPS = { crystaltree: ['crystalTree', 1.0], datapillar: ['dataPillar', 1.0] };
// small props only drawn near the camera
export const SMALL = new Set(['fern', 'mushroom', 'stone', 'reeds', 'lily', 'flowers', 'wheat', 'pebbles', 'drybush', 'rubble', 'succulent', 'bones', 'shell', 'shard', 'glowshroom', 'riftshard', 'coral']);

/* ---------- figures: keepers and wardens, real Sendlings (js/meta/folk.js) merged into the batch ---------- */
// (the Sendling must be in: sendlands-install.js waits for warmFolk before the art is built; without it, nobody stands)
export function figure(b, color, { helm = false, spear = false, hood = false, s = 1 } = {}) {
  const soup = folkSoup(folkColors(color, helm ? 1 : hood ? 2 : 0), { detail: 'near' });
  if (soup) b.raw('toon', soup, M.compose(V.set(0, 0, 0), Q.identity(), S.set(s, s, s)).premultiply(b.base), WHITE_C);
  if (spear) { b.put('toon', 'cyl6', C.woodDk, 0.62 * s, 1.1 * s, 0.1 * s, 0.03, 2.2 * s, 0.03); b.put('glow', 'cone6', C.cyan, 0.62 * s, 2.3 * s, 0.1 * s, 0.07, 0.25, 0.07); }
}

/* ---------- sites (SPEC.md: nodes by skill and tier, beacons, shrines, waystones, camps, plots, posts, carts) ---------- */
// A node's base is static (merged); what you gather is its "bloom" (instanced per chunk, tinted by tier, hidden while
// the node is depleted). Each skill's bloom is one small shape.
export const NODE_BASE = {
  hashing(b) { b.put('flat', 'dod', '#5a4a8a', 0, 0.2, 0, 0.7, 0.4, 0.6); b.put('flat', 'dod', '#4a3a7a', 0.5, 0.1, 0.3, 0.3); },
  farming(b) { b.put('toon', 'half', '#6a4a2a', 0, 0, 0, 0.7, 0.18, 0.7); for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; b.put('flat', 'cone6', '#3aa848', Math.cos(a) * 0.35, 0.25, Math.sin(a) * 0.35, 0.12, 0.45, 0.05, Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8); } },
  fishing(b) { b.put('toon', 'cyl6', C.woodDk, 0, 0.6, 0, 0.07, 1.2, 0.07); b.put('toon', 'box', C.wood, 0.25, 1.15, 0, 0.5, 0.05, 0.05); b.put('glow', 'sph', '#ffd23a', 0.48, 1.05, 0, 0.07); },
  validating(b) { b.put('toon', 'cyl6', '#2a3a5a', 0, 0.3, 0, 0.5, 0.6, 0.5); b.put('glow', 'cyl6', '#5affc8', 0, 0.62, 0, 0.52, 0.04, 0.52); },
  bridging(b) { for (const s of [-1, 1]) { b.put('toon', 'box', '#8a7ab8', s * 0.6, 0.55, 0, 0.26, 1.1, 0.26); b.put('toon', 'box', '#b7a8d8', s * 0.6, 1.14, 0, 0.34, 0.08, 0.34); } },
  warding(b) { b.put('toon', 'cyl6', C.woodDk, 0, 0.45, 0, 0.08, 0.9, 0.08); b.put('toon', 'box', '#6a4a8a', 0, 0.92, 0.05, 0.55, 0.05, 0.4, -0.5); b.put('toon', 'box', C.cream, 0, 0.95, 0.06, 0.45, 0.02, 0.32, -0.5); },
  trading(b) { b.put('toon', 'box', C.wood, 0, 0.25, 0, 0.6, 0.5, 0.6); b.put('toon', 'box', C.woodDk, 0.4, 0.2, 0.3, 0.4, 0.4, 0.4, 0, 0.4); b.put('toon', 'cyl6', C.woodDk, -0.3, 0.8, 0, 0.03, 1.1, 0.03); b.put('glow', 'box', '#ffd23a', -0.1, 1.2, 0, 0.36, 0.22, 0.02); },
  spirit(b) { for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; b.put('flat', 'dod', '#7a8a7a', Math.cos(a) * 0.6, 0.15, Math.sin(a) * 0.6, 0.16, 0.22, 0.16); } b.put('flat', 'disc', '#3aa848', 0, 0.02, 0, 0.6); },
};
export const NODE_BLOOM = {
  hashing(b) { b.put('gem', 'oct', '#ffffff', 0, 0.9, 0, 0.26, 0.85, 0.26, 0.05); b.put('gem', 'oct', '#ffffff', 0.3, 0.6, 0.12, 0.16, 0.55, 0.16, 0.2, 0, -0.4); b.put('gem', 'oct', '#ffffff', -0.28, 0.55, -0.1, 0.15, 0.5, 0.15, -0.1, 0, 0.45); },
  farming(b) { b.put('glow', 'sph', '#ffffff', 0, 0.62, 0, 0.18); for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; b.put('glow', 'sph', '#ffffff', Math.cos(a) * 0.2, 0.6, Math.sin(a) * 0.2, 0.11, 0.06, 0.11); } },
  fishing(b) { b.put('glow', 'ring', '#ffffff', 0.9, 0.04, 0.4, 0.5, 0.5, 0.5, Math.PI / 2); b.put('glow', 'cone6', '#ffffff', 0.9, 0.12, 0.4, 0.08, 0.2, 0.15); },
  validating(b) { b.put('glow', 'box', '#ffffff', 0, 1.25, 0, 0.42, 0.42, 0.42, 0.6, 0.6, 0); },
  bridging(b) { b.put('glow', 'box', '#ffffff', 0, 0.95, 0, 1.05, 0.08, 0.08); b.put('glow', 'box', '#ffffff', 0, 0.75, 0, 1.05, 0.05, 0.05); },
  warding(b) { b.put('glow', 'ring', '#ffffff', 0, 1.55, 0, 0.32, 0.32, 0.32); b.put('glow', 'oct', '#ffffff', 0, 1.55, 0, 0.08, 0.14, 0.08); },
  trading(b) { for (let k = 0; k < 4; k++) b.put('toon', 'cyl', '#ffffff', 0, 0.55 + k * 0.06, 0, 0.16, 0.05, 0.16); },
  spirit(b) { b.put('glow', 'sph', '#ffffff', 0, 1.0, 0, 0.22); b.put('glow', 'ring', '#ffffff', 0, 1.0, 0, 0.38, 0.38, 0.38, Math.PI / 2); },
};
export const SITE = {
  beacon(b) { // a stone tower carrying a brazier; the flame is instanced (the holder's colour)
    b.put('flat', 'cyl6', '#6a5a8a', 0, 0.3, 0, 1.1, 0.6, 1.1);
    b.put('flat', 'cyl6', '#8a7ab8', 0, 1.8, 0, 0.55, 2.6, 0.55);
    b.put('flat', 'cyl6', '#b7a8d8', 0, 3.2, 0, 0.85, 0.3, 0.85);
    b.put('toon', 'cone6', '#3a2458', 0, 3.5, 0, 0.75, 0.4, 0.75, Math.PI);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; b.put('toon', 'box', '#3a2458', Math.cos(a) * 0.72, 3.7, Math.sin(a) * 0.72, 0.12, 0.3, 0.12); }
  },
  shrine(b) { // an open shrine: four pillars, a ring roof, a halo you meditate under
    b.put('toon', 'cyl', '#d8d0e8', 0, 0.12, 0, 2.0, 0.24, 2.0);
    for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + Math.PI / 4; b.put('toon', 'cyl', '#f4f0ff', Math.cos(a) * 1.5, 1.4, Math.sin(a) * 1.5, 0.16, 2.6, 0.16); }
    b.put('toon', 'tor', '#c8c0e0', 0, 2.75, 0, 1.6, 1.6, 1.6, Math.PI / 2);
    b.put('toon', 'cone', '#8a7ab8', 0, 3.2, 0, 1.6, 0.8, 1.6);
    b.put('glow', 'ring', '#e8b84a', 0, 2.1, 0, 0.7, 0.7, 0.7, Math.PI / 2);
    b.put('toon', 'cyl6', '#b7a8d8', 0, 0.45, 0, 0.35, 0.5, 0.35);
    b.put('glow', 'sph', '#e8c860', 0, 0.85, 0, 0.13);
  },
  waystone(b) {
    b.put('flat', 'cyl6', '#6a5a8a', 0, 0.15, 0, 0.8, 0.3, 0.8);
    b.put('flat', 'box', '#8a80b0', 0, 1.3, 0, 0.7, 2.3, 0.4, 0, 0, 0.03);
    b.put('flat', 'pyr', '#a49ac8', 0, 2.65, 0, 0.5, 0.5, 0.3, 0, Math.PI / 4);
    for (let k = 0; k < 3; k++) b.put('glow', 'box', '#7ae0ff', 0, 0.8 + k * 0.5, 0.21, 0.4, 0.06, 0.02);
  },
  camp(b) { // the fire ring at a camp's own spot (tents are props round it)
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; b.put('flat', 'dod', '#7a7090', Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55, 0.14); }
    for (let k = 0; k < 3; k++) b.put('toon', 'cyl6', C.woodDk, 0, 0.1, 0, 0.06, 0.8, 0.06, Math.PI / 2, (k / 3) * Math.PI, 0);
    b.put('glow', 'cone6', '#ff8a2a', 0, 0.4, 0, 0.28, 0.6, 0.28); b.put('glow', 'cone6', '#ffe08a', 0, 0.32, 0, 0.14, 0.36, 0.14);
    for (const [x, z] of [[1.6, 1.0], [-1.4, 1.3]]) { b.put('toon', 'box', C.wood, x, 0.25, z, 0.5, 0.5, 0.5, 0, x); }
  },
  post(b) { // a trading post: a market stall with a price board
    b.put('toon', 'box', C.wood, 0, 0.5, 0, 2.2, 1.0, 1.0);
    b.put('toon', 'box', C.woodDk, 0, 1.02, 0, 2.3, 0.06, 1.1);
    for (const x of [-1.05, 1.05]) b.put('toon', 'cyl6', C.woodDk, x, 1.3, -0.45, 0.05, 2.6, 0.05);
    for (let k = 0; k < 4; k++) b.put('toon', 'box', k % 2 ? '#ffd23a' : C.white, -0.82 + k * 0.55, 2.55, -0.1, 0.55, 0.06, 1.2, 0.25);
    b.put('toon', 'box', '#2a1a3a', 0, 1.9, -0.47, 1.6, 0.8, 0.05);
    b.put('glow', 'box', '#c8ff2e', -0.3, 1.95, -0.44, 0.6, 0.06, 0.02); b.put('glow', 'box', C.white, 0.35, 1.75, -0.44, 0.5, 0.06, 0.02);
    for (let k = 0; k < 3; k++) b.put('toon', 'sph', ['#ff8a3d', '#8ad43a', '#ffd23a'][k], -0.6 + k * 0.6, 1.12, 0.15, 0.14);
  },
  merchant(b) { // a travelling merchant's cart under a striped canopy
    b.put('toon', 'box', C.wood, 0, 0.75, 0, 2.2, 0.7, 1.2);
    for (const x of [-0.75, 0.75]) for (const z of [-0.65, 0.65]) b.put('toon', 'cyl', C.woodDk, x, 0.38, z, 0.36, 0.08, 0.36, Math.PI / 2);
    b.put('toon', 'half', C.white, 0, 1.5, 0, 1.25, 0.9, 0.75);
    b.put('toon', 'half', C.trim, 0, 1.52, 0, 1.15, 0.85, 0.5);
    b.put('toon', 'box', C.woodDk, 1.55, 0.55, 0, 1.1, 0.06, 0.06);
    b.put('toon', 'cyl', '#b07a48', -0.5, 1.25, 0.4, 0.22, 0.4, 0.22); b.put('toon', 'cyl', '#8a5a32', 0.2, 1.25, 0.45, 0.2, 0.36, 0.2);
    b.put('glow', 'sph', '#ffd23a', 1.05, 1.9, 0.6, 0.09);
  },
  ascendant(b) { // The Ascendant Gate: a ring of pale stone at the end of the world, a door of light in it
    for (const s of [-1, 1]) { b.put('toon', 'box', '#e8e0ff', 0, 1.4, s * 3.2, 1.0, 2.8, 1.0); b.put('glow', 'box', C.cyan, 0.52, 1.4, s * 3.2, 0.04, 2.2, 0.5); }
    b.put('toon', 'tor', '#f4f0ff', 0, 4.2, 0, 3.6, 3.6, 3.0, 0, Math.PI / 2);
    b.put('glow', 'ring', '#fff4b0', 0, 4.2, 0, 3.3, 3.3, 3.3, 0, Math.PI / 2);
    b.put('glow', 'disc', '#9fe0ff', 0, 4.2, 0, 3.0, 1, 3.0, 0, 0, Math.PI / 2);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; b.put('gem', 'oct', '#fff4b0', Math.cos(a) * 0.6, 4.2 + Math.sin(a) * 4.6, Math.cos(a) * 4.6, 0.25, 0.6, 0.25); }
  },
};

/* ---------- crossings ---------- */

/* ---------- the Citadel ---------- */
const WALL_H = 4.4;
export const CITADEL = {
  /** One straight run of wall from a to b (tiles), with a walkway, parapets and crenels, skipping gate gaps. */
  wall(b, [ax, ay], [bx, by], gaps) {
    const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len, ry = Math.atan2(ux, uy);
    const runs = []; let t0 = 0;
    for (const [g0, g1] of gaps) { runs.push([t0, g0]); t0 = g1; }
    runs.push([t0, len]);
    for (const [s0, s1] of runs) {
      if (s1 - s0 < 0.2) continue;
      const m = (s0 + s1) / 2, x = ax + ux * m, y = ay + uy * m, L = s1 - s0;
      b.at(x, y, ry);
      b.put('flat', 'box', '#9a8cc0', 0, WALL_H / 2, 0, 1.6, WALL_H, L);
      b.put('flat', 'box', '#b7a8d8', 0, 0.35, 0, 1.9, 0.7, L); // plinth
      b.put('toon', 'box', '#c8bce0', 0, WALL_H + 0.05, 0, 1.75, 0.1, L); // the walkway
      for (const s of [-1, 1]) {
        b.put('toon', 'box', '#8a7ab8', s * 0.82, WALL_H + 0.35, 0, 0.18, 0.5, L);
        for (let z = -L / 2 + 0.45; z < L / 2; z += 1.1) b.put('toon', 'box', '#a49ac8', s * 0.82, WALL_H + 0.8, z, 0.24, 0.42, 0.55);
      }
      b.put('glow', 'box', C.white, -0.82, WALL_H - 0.5, 0, 0.04, 0.08, L);
      b.put('glow', 'box', C.trim, 0.82, WALL_H - 0.5, 0, 0.04, 0.08, L);
    }
  },
  tower(b, x, y, r, h, ry = 0) {
    b.at(x, y, ry);
    b.put('flat', 'cyl', '#8a7ab8', 0, h / 2, 0, r, h, r);
    b.put('flat', 'cyl', '#b7a8d8', 0, 0.4, 0, r + 0.25, 0.8, r + 0.25);
    b.put('toon', 'cyl', '#c8bce0', 0, h + 0.15, 0, r + 0.3, 0.3, r + 0.3);
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; b.put('toon', 'box', '#a49ac8', Math.cos(a) * (r + 0.15), h + 0.55, Math.sin(a) * (r + 0.15), 0.32, 0.5, 0.32, 0, -a); }
    b.put('flat', 'cone', '#5a3a7a', 0, h + 1.9, 0, r + 0.2, 2.6, r + 0.2);
    b.put('glow', 'cyl', C.white, 0, h - 0.6, 0, r + 0.03, 0.12, r + 0.03);
    b.put('toon', 'cyl6', C.woodDk, 0, h + 3.6, 0, 0.04, 1.2, 0.04);
    b.put('toon', 'box', C.trim, 0.32, h + 3.9, 0, 0.6, 0.36, 0.03);
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 + 0.5; b.put('glow', 'box', '#ffe56a', Math.cos(a) * r, h * 0.6, Math.sin(a) * r, 0.3, 0.5, 0.3, 0, -a); }
  },
  /** A gatehouse: the arch over the opening, banners, and a warden each side (the towers are drawn by tower()). */
  gatehouse(b, gh) {
    const a = (gh.dir * Math.PI) / 180, ry = -a; // the arch spans along the wall: local x along it
    b.at(gh.x, gh.y, ry);
    b.put('flat', 'box', '#9a8cc0', 0, WALL_H + 1.4, 0, 7.4, 1.6, 2.0);
    b.put('toon', 'arch', '#c8bce0', 0, WALL_H - 1.2, 0, 2.6, 2.6, 2.0);
    b.put('toon', 'box', '#c8bce0', 0, WALL_H + 2.3, 0, 8.0, 0.25, 2.3);
    for (let k = 0; k < 7; k++) b.put('toon', 'box', '#a49ac8', -3.3 + k * 1.1, WALL_H + 2.7, 1.0, 0.5, 0.5, 0.3);
    for (const s of [-1, 1]) { // banners on both faces
      b.put('toon', 'box', '#5a3a7a', s * 2.0, WALL_H, 1.05, 0.9, 2.2, 0.05);
      b.put('glow', 'box', C.trim, s * 2.0, WALL_H + 0.3, 1.09, 0.4, 0.4, 0.02);
      b.put('toon', 'box', '#5a3a7a', s * 2.0, WALL_H, -1.05, 0.9, 2.2, 0.05);
      b.put('glow', 'box', C.white, s * 2.0, WALL_H + 0.3, -1.09, 0.4, 0.4, 0.02);
    }
    b.put('glow', 'box', C.cyan, 0, WALL_H + 0.62, 1.02, 3.4, 0.1, 0.04);
    b.put('glow', 'box', C.cyan, 0, WALL_H + 0.62, -1.02, 3.4, 0.1, 0.04);
  },
  /** The Send Flame: a stepped dais, four columns rising to a crown, the Flame floating in it (the flame itself is animated, in art.js). */
  flame(b, x, y) {
    b.at(x, y);
    b.put('toon', 'cyl', '#c8bce0', 0, 0.1, 0, 5.2, 0.2, 5.2);
    b.put('toon', 'cyl', '#d8d0ec', 0, 0.25, 0, 3.6, 0.15, 3.6);
    b.put('glow', 'ring', C.trim, 0, 0.34, 0, 3.4, 3.4, 3.4, Math.PI / 2);
    b.put('glow', 'ring', C.white, 0, 0.22, 0, 5.0, 5.0, 5.0, Math.PI / 2);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; b.put('glow', 'box', k % 2 ? C.cyan : C.trim, Math.cos(a) * 2, 0.34, Math.sin(a) * 2, 0.9, 0.02, 0.12, 0, -a); }
    for (const deg of [45, 135, 225, 315]) {
      const a = (deg * Math.PI) / 180, cx = Math.sin(a) * 3.2, cz = -Math.cos(a) * 3.2;
      b.put('toon', 'box', '#b7a8d8', cx, 0.5, cz, 1.0, 0.6, 1.0);
      b.put('flat', 'cyl6', '#8a7ab8', cx, 5.2, cz, 0.35, 9.6, 0.35);
      b.put('glow', 'cyl6', C.white, cx, 5.2, cz, 0.37, 0.12, 0.37);
      b.put('glow', 'cyl6', C.trim, cx, 8.4, cz, 0.37, 0.12, 0.37);
      b.put('flat', 'cyl6', '#8a7ab8', cx * 0.55, 11.0, cz * 0.55, 0.22, 3.4, 0.22, Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55);
    }
    b.put('toon', 'tor', '#c8bce0', 0, 10.2, 0, 2.6, 2.6, 2.6, Math.PI / 2);
    b.put('glow', 'ring', C.trim, 0, 10.2, 0, 2.95, 2.95, 2.95, Math.PI / 2);
    b.put('flat', 'cone6', '#5a3a7a', 0, 13.4, 0, 0.6, 2.4, 0.6);
    b.put('glow', 'oct', C.trim, 0, 15.0, 0, 0.35, 0.7, 0.35);
    b.put('toon', 'cyl', '#b7a8d8', 0, 9.4, 0, 1.2, 0.35, 1.2); // the bowl the Flame burns over
    b.put('glow', 'cyl', '#ffb340', 0, 9.6, 0, 1.0, 0.06, 1.0);
  },
  booth(b, o) { // a guild's booth: a counter, an awning in its colour, its emblem on top
    b.at(o.x, o.y, o.ry);
    b.put('toon', 'box', '#8a7ab8', 0, 0.5, 0.45, o.w, 1.0, 0.55);
    b.put('toon', 'box', '#c8bce0', 0, 1.02, 0.45, o.w + 0.1, 0.08, 0.65);
    for (const x of [-o.w / 2 + 0.1, o.w / 2 - 0.1]) b.put('toon', 'cyl6', '#5a3a7a', x, 1.4, -o.d / 2 + 0.15, 0.06, 2.8, 0.06);
    b.put('toon', 'box', o.color, 0, 2.55, 0.1, o.w + 0.3, 0.1, o.d + 0.3, 0.22);
    b.put('glow', 'box', o.color, 0, 2.38, o.d / 2 + 0.43, o.w + 0.3, 0.06, 0.04);
    b.put('toon', 'box', '#3a2458', 0, 1.8, -o.d / 2 + 0.12, o.w - 0.3, 1.3, 0.06);
    emblem(b, o.emblem, o.color, 0, 3.15, 0);
  },
  stall(b, o) { // a Barter Row stall
    b.at(o.x, o.y, o.ry);
    b.put('toon', 'box', C.wood, 0, 0.5, 0.4, o.w, 1.0, 0.8);
    b.put('toon', 'box', '#5a3a7a', 0, 1.4, -0.6, o.w, 2.8, 0.25);
    for (const x of [-o.w / 2 + 0.1, o.w / 2 - 0.1]) b.put('toon', 'cyl6', C.woodDk, x, 1.4, 0.75, 0.06, 2.8, 0.06);
    for (let k = 0; k < 4; k++) b.put('toon', 'box', k % 2 ? o.color : C.cream, -o.w / 2 + 0.4 + k * (o.w - 0.8) / 3, 2.75, 0.1, (o.w - 0.4) / 4 + 0.05, 0.08, 1.6, 0.2);
    for (let k = 0; k < 4; k++) b.put('toon', k % 2 ? 'sph' : 'box', ['#ff8a3d', '#ffd23a', '#9aa6ff', '#ff6ad5'][k], -1.1 + k * 0.7, 1.15, 0.35, 0.18);
    b.put('glow', 'box', o.color, 0, 2.2, -0.45, o.w - 0.6, 0.08, 0.04);
  },
  /** The Hall of Legends: two wings either side of the north avenue joined by an arch the street runs under. */
  legends(b, [x, y]) {
    b.at(x, y);
    for (const s of [-1, 1]) {
      const cx = s * 4.6, cz = -0.6;
      b.put('flat', 'box', '#9a8cc0', cx, 2.2, cz, 3.2, 4.4, 3.4);
      b.put('flat', 'pyr', '#5a3a7a', cx, 5.3, cz, 2.6, 1.8, 2.6, 0, Math.PI / 4);
      for (let k = 0; k < 3; k++) b.put('toon', 'cyl', '#e8e0ff', cx - 1.0 + k, 1.6, cz + 1.8, 0.16, 3.2, 0.16);
      b.put('toon', 'box', '#c8bce0', cx, 3.3, cz + 1.8, 3.4, 0.25, 0.5);
      b.put('glow', 'box', '#ffb340', cx, 2.6, cz + 1.72, 2.0, 0.08, 0.04);
      figure(b, '#ffb340', { helm: s > 0, hood: s < 0 });
    }
    b.put('toon', 'arch', '#c8bce0', 0, 3.8, -0.6, 3.0, 2.2, 3.0);
    b.put('flat', 'box', '#9a8cc0', 0, 6.4, -0.6, 7.2, 1.0, 1.6);
    b.put('glow', 'box', '#ffb340', 0, 6.4, 0.22, 4.8, 0.14, 0.04);
    b.put('gem', 'oct', '#ffb340', 0, 7.5, -0.6, 0.45, 0.9, 0.45);
    b.put('toon', 'box', '#3a2458', 0, 5.2, 0.15, 3.4, 1.3, 0.06); // the board of names
  },
  /** The Shrine of Return: six pillars, a halo and a rune circle you wake on. */
  shrine(b, [x, y]) {
    b.at(x, y);
    b.put('toon', 'cyl', '#d8d0ec', 0, 0.06, 0, 3.0, 0.12, 3.0);
    b.put('glow', 'ring', '#c89a3a', 0, 0.13, 0, 2.2, 2.2, 0.5, Math.PI / 2);
    b.put('glow', 'ring', '#2a9ab8', 0, 0.13, 0, 1.2, 1.2, 0.5, Math.PI / 2);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, px = Math.cos(a) * 3.5, pz = Math.sin(a) * 3.5;
      b.put('toon', 'cyl', '#f4f0ff', px, 1.8, pz, 0.22, 3.6, 0.22);
      b.put('toon', 'cyl', '#c8bce0', px, 3.65, pz, 0.3, 0.16, 0.3);
      b.put('glow', 'sph', '#e8b84a', px, 3.85, pz, 0.12);
    }
    b.put('glow', 'ring', '#e8b84a', 0, 4.4, 0, 2.4, 2.4, 2.4, Math.PI / 2);
  },
  /** The Sage's Garden: hedges round a pavilion, flower beds (the trees are crystal trees, instanced). */
  garden(b, [x, y], hedges) {
    for (const h of hedges) { b.at(h.disc[0], h.disc[1], -h.hedge); b.put('flat', 'box', '#2f9a46', 0, 0.5, 0, 0.9, 1.0, 1.2); b.put('flat', 'box', '#3cb050', 0, 1.02, 0, 0.8, 0.08, 1.1); }
    b.at(x, y);
    b.put('toon', 'cyl', '#d8d0ec', 0, 0.1, 0, 2.4, 0.2, 2.4);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.26; b.put('toon', 'cyl6', '#f4f0ff', Math.cos(a) * 2.1, 1.4, Math.sin(a) * 2.1, 0.08, 2.6, 0.08); }
    b.put('flat', 'cone6', '#3aa86a', 0, 3.2, 0, 2.7, 1.3, 2.7);
    b.put('glow', 'cyl6', C.trim, 0, 2.62, 0, 2.6, 0.06, 2.6);
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2, r = 4.2; b.put('toon', 'sph', ['#ff6ad5', '#ffd23a', '#5ab4ff', '#ffffff', '#ff8a3d'][k % 5], Math.cos(a) * r, 0.25, Math.sin(a) * r, 0.18); b.put('flat', 'ico', '#3aa848', Math.cos(a) * r, 0.12, Math.sin(a) * r, 0.3, 0.16, 0.3); }
    b.put('flat', 'dod', '#8a80b0', 0, 0.35, 0, 0.5, 0.3, 0.5); // the Sage's seat
  },
  lamp(b, x, y) { b.at(x, y); b.put('toon', 'cyl6', '#3a2458', 0, 1.4, 0, 0.07, 2.8, 0.07); b.put('toon', 'cyl6', '#5a3a7a', 0, 0.1, 0, 0.22, 0.2, 0.22); b.put('glow', 'sph', '#e8b060', 0, 2.95, 0, 0.13); b.put('toon', 'cone6', '#3a2458', 0, 3.15, 0, 0.24, 0.2, 0.24); },
  bench(b, o) { b.at(o.x, o.y, o.ry); b.put('toon', 'box', C.wood, 0, 0.42, 0, 1.6, 0.08, 0.45); b.put('toon', 'box', C.wood, 0, 0.75, -0.2, 1.6, 0.45, 0.06); for (const x of [-0.65, 0.65]) b.put('toon', 'box', '#3a2458', x, 0.2, 0, 0.08, 0.4, 0.4); },
};
function emblem(b, kind, color, x, y, z) {
  const g = (p, ...a) => b.put('glow', p, color, x + (a[0] || 0), y + (a[1] || 0), z + (a[2] || 0), ...a.slice(3));
  if (kind === 'sword') { g('box', 0, 0.1, 0, 0.08, 0.7, 0.04); g('box', 0, -0.2, 0, 0.32, 0.06, 0.06); }
  else if (kind === 'shield') { g('cyl6', 0, 0, 0, 0.28, 0.06, 0.28, Math.PI / 2); }
  else if (kind === 'orb' || kind === 'heart') g('sph', 0, 0, 0, 0.24);
  else if (kind === 'gem' || kind === 'cube') g(kind === 'gem' ? 'oct' : 'box', 0, 0, 0, 0.22, kind === 'gem' ? 0.36 : 0.3, 0.22, 0.5, 0.5);
  else if (kind === 'leaf') g('cone6', 0, 0, 0, 0.16, 0.5, 0.06, 0, 0, 0.5);
  else if (kind === 'fish') { g('sph', 0, 0, 0, 0.26, 0.14, 0.08); g('cone6', -0.32, 0, 0, 0.12, 0.2, 0.06, 0, 0, Math.PI / 2); }
  else if (kind === 'coin') g('cyl', 0, 0, 0, 0.24, 0.05, 0.24, Math.PI / 2);
  else if (kind === 'eye') { g('sph', 0, 0, 0, 0.28, 0.14, 0.06); }
  else if (kind === 'arch') g('arch', 0, -0.15, 0, 0.28, 0.28, 0.3);
  else g('cone6', 0, 0, 0, 0.18, 0.4, 0.18);
}
