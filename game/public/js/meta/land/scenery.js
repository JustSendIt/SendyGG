// The Sendlands' scenery, streamed with the ground (stream-land.js): what grows and stands in each near chunk (land.js
// chunkFacts' props: the Universe's own trees from trees.js, its rocks (nature.js), palms, crystal trees and data pillars, and the
// land's kit props), the far forest (far-trees.js: the same trees as cards, from the 512 m tiles, out to the haze), the lawn
// (grass.js's clumps bending in wind.js's wind, as on the islands and Send Golf's course), the villages (hamlets round a
// paved square and its well: a hall and two more of the Universe's places at village size among the cottages, walks
// to the doors, lamps, a market stall, gardens and rails), the folk who go about them and the town, and the landmarks
// out in the land (landmarks.js: every region's ruin and watchtower, and each boss's lair).
//
// Every repeated thing is one instanced draw for the whole of what's near (a pool per kind: a chunk adds its block of
// instances and takes it away again), so the draw calls don't grow with the chunks. A chunk's props sit in 32 m cells:
// close cells draw the trees' detailed build and the small things (ferns, flowers, pebbles), further ones the trees'
// lighter build only. Trunks, rocks, ruins and houses are colliders while their chunk is near.
//
//   const S = await createScenery({ scene, meta, A, stream, ground, colliders, phone })
//   S.update(dt, t, x, z)   every frame (four times a second for the heavier bookkeeping)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as G from "/realm/citadel/geo.js";
import { Batch, BUILD, SMALL, bakeModel, putBaked, figure, REGION_TINT, C } from "/realm/citadel/kit.js";
import { CHUNK, RECIPES } from "/realm/citadel/land.js";
import { FIELDS, fieldAt } from "/realm/citadel/ground.js";
import { createFarTrees } from "./far-trees.js";
import { createLawn, floorsNear, onFloor } from "./lawn.js";
import { createVillages } from "./villages.js";
import { SPECIES, createTrees, leafSteps, speciesGeometry } from "../trees.js";
import { clumpGeo } from "../grass.js";
import { createWind, WIND_GLSL } from "../wind.js";
import { neon } from "../mats.js";
import { breath, inSteps } from "../../engine/breath.js";
import { fairDice, NOISE } from "../../engine/land.js";
import { fileUrl, getManifest, loadGLB, loadManifest } from "../assets.js";
import { createLandmarks } from "./landmarks.js";
import { palmParts, partGeometry } from "../palm.js";
import { createPool, flushPools } from "./pool.js";
import { createFolk, folkColors } from "../folk.js";

const TAU = Math.PI * 2;
const CELL = 32, CELLS = CHUNK / CELL; // a near chunk's props in CELLS² cells of CELL m
const h01 = (x, z, s) => G.hash(Math.round(x * 7), Math.round(z * 7), s);
const clock = () => performance.now();

/** A stand of a crop: thin stalks, a leaf or two, an ear at each tip (color.r: 0 at the root, 1 at the ear). */
function cropGeo() {
  const pos = [], nor = [], col = [], idx = [], put = (x, y, z, n, c) => (pos.push(x, y, z), nor.push(...n), col.push(c, 0, 0), pos.length / 3 - 1);
  for (let k = 0; k < 8; k++) {
    const a = k * 2.4, d = 0.07 + 0.11 * Math.sqrt(k), h = 0.42 + 0.17 * G.hash(k, 3, 5), x = Math.cos(a) * d, z = Math.sin(a) * d, lx = Math.cos(a + 0.5) * 0.1, lz = Math.sin(a + 0.5) * 0.1, n = [Math.cos(a) * 0.5, 0.6, Math.sin(a) * 0.5], sx = -Math.sin(a) * 0.007, sz = Math.cos(a) * 0.007;
    const b = put(x - sx, 0, z - sz, n, 0); put(x + sx, 0, z + sz, n, 0), put(x + lx * 0.4 + sx, h * 0.62, z + lz * 0.4 + sz, n, 0.55), put(x + lx * 0.4 - sx, h * 0.62, z + lz * 0.4 - sz, n, 0.55), put(x + lx, h, z + lz, n, 0.8), idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b + 3, b + 2, b + 4);
    const tx = x + lx, tz = z + lz, e = put(tx + lx * 0.5, h + 0.15, tz + lz * 0.5, [0, 1, 0], 1), q = put(tx, h - 0.02, tz, n, 0.75), ring = [0, 1, 2].map((i) => { const t = (i / 3) * TAU; return put(tx + lx * 0.12 + Math.cos(t) * 0.02, h + 0.045, tz + lz * 0.12 + Math.sin(t) * 0.02, [Math.cos(t), 0.3, Math.sin(t)], 0.95); });
    for (let i = 0; i < 3; i++) idx.push(ring[i], ring[(i + 1) % 3], e, ring[(i + 1) % 3], ring[i], q);
    if (k % 2) { const f = a + 1.9, l = put(x, h * 0.25, z, n, 0.25); put(x + Math.cos(f) * 0.09, h * 0.5, z + Math.sin(f) * 0.09, n, 0.5), put(x + Math.cos(f) * 0.2, h * 0.42, z + Math.sin(f) * 0.2, n, 0.6), put(x + Math.cos(f) * 0.1 + 0.012, h * 0.47, z + Math.sin(f) * 0.1 - 0.012, n, 0.5), idx.push(l, l + 1, l + 3, l + 1, l + 2, l + 3); }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v] of [["position", pos], ["normal", nor], ["color", col]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  return g;
}

/** A clump of poppies: thin stems, each with an open cup of five petals round a dark heart (color.r: 0 the stem's green, 1 the petals' red). */
function poppyGeo() {
  const pos = [], nor = [], col = [], idx = [], put = (x, y, z, n, c) => (pos.push(x, y, z), nor.push(...n), col.push(c, 0, 0), pos.length / 3 - 1);
  for (let k = 0; k < 5; k++) {
    const a = k * 2.4 + 0.4, d = 0.1 + 0.17 * Math.sqrt(k), h = 0.4 + 0.24 * G.hash(k, 7, 5), x = Math.cos(a) * d, z = Math.sin(a) * d, tx = x + Math.cos(a + 0.6) * 0.07, tz = z + Math.sin(a + 0.6) * 0.07, n = [Math.cos(a) * 0.4, 0.8, Math.sin(a) * 0.4];
    const s0 = put(x - 0.007, 0, z, n, 0); put(x + 0.007, 0, z, n, 0), put(tx + 0.005, h, tz, n, 0.12), put(tx - 0.005, h, tz, n, 0.12), idx.push(s0, s0 + 1, s0 + 2, s0, s0 + 2, s0 + 3);
    const l0 = put(x, h * 0.1, z, n, 0.05); put(x + Math.cos(a + 2) * 0.13, h * 0.34, z + Math.sin(a + 2) * 0.13, n, 0.1), put(x + Math.cos(a + 2.35) * 0.09, h * 0.2, z + Math.sin(a + 2.35) * 0.09, n, 0.05), idx.push(l0, l0 + 1, l0 + 2);
    const lean = 0.16, R0 = 0.085 + 0.03 * G.hash(k, 2, 8), up = (r, y, t) => [tx + Math.cos(t) * r + Math.cos(a) * lean * y, h + y + Math.cos(t - a) * r * -lean * 1.6, tz + Math.sin(t) * r + Math.sin(a) * lean * y];
    for (let i = 0; i < 5; i++) { // (each petal a little fan, cupped, lapping its neighbour)
      const t = (i / 5) * TAU + k, m = [Math.cos(t) * 0.45, 0.85, Math.sin(t) * 0.45], c = put(...up(0.012, 0, t), m, 0.62), p = [put(...up(R0 * 0.72, 0.026, t - 0.72), m, 0.9), put(...up(R0 * 1.04, 0.056, t - 0.36), m, 1), put(...up(R0 * 1.08, 0.05, t + 0.1), m, 0.95), put(...up(R0 * 1.02, 0.058, t + 0.42), m, 1), put(...up(R0 * 0.72, 0.028, t + 0.74), m, 0.9)];
      for (let j = 0; j < 4; j++) idx.push(c, p[j + 1], p[j]);
    }
    const o = put(tx, h + 0.036, tz, [0, 1, 0], -0.35), ring = [0, 1, 2, 3, 4].map((i) => put(...up(0.02, 0.018, (i / 5) * TAU), [0, 1, 0], -0.3)); // (the dark heart)
    for (let i = 0; i < 5; i++) idx.push(o, ring[(i + 1) % 5], ring[i]);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v] of [["position", pos], ["normal", nor], ["color", col]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  return g;
}

/**
 * What the land's props are made of, read from their color: cut stone (its beds and pits), timber (its grain down its
 * length), plaster and cloth (a soft weave), leaves (light and dark through them), and the wear of the weather on all of it.
 */
function made() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, name: "LandToon" });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vMW, vMN;").replace("#include <begin_vertex>", `#include <begin_vertex>
      { vec4 mw = vec4(transformed, 1.0); vec3 mn = objectNormal;
      #ifdef USE_INSTANCING
        mw = instanceMatrix * mw; mn = mat3(instanceMatrix) * mn;
      #endif
      vMW = (modelMatrix * mw).xyz; vMN = normalize(mat3(modelMatrix) * mn); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vMW, vMN; float mH = 0.0, mR = 0.86;\n${fairDice(NOISE)}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      {
        vec3 c = diffuseColor.rgb, n = normalize(vMN), a = abs(n); vec2 q = a.y > 0.62 ? vMW.xz : a.x > a.z ? vMW.zy : vMW.xy;
        float px = max(length(dFdx(vMW)), length(dFdy(vMW))), k1 = 1.0 - smoothstep(0.05, 0.4, px), k2 = 1.0 - smoothstep(0.008, 0.05, px);
        float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), sat = (hi - lo) / max(hi, 0.004), lum = dot(c, vec3(0.3, 0.6, 0.1));
        float green = smoothstep(0.02, 0.16, (c.g - max(c.r, c.b)) / max(hi, 0.004)), wood = (1.0 - green) * smoothstep(0.45, 0.68, sat) * step(c.b, c.r) * (1.0 - smoothstep(0.22, 0.5, lum)), stone = (1.0 - green) * (1.0 - smoothstep(0.3, 0.5, sat));
        float big = n21(q * 0.31 + 5.0), mid = n21(q * 1.7 + 2.0), fine = mix(0.5, n21(q * 9.0), k1), grit = mix(0.5, n21(q * 41.0 + 8.0), k2);
        float bed = n21(vec2(q.x * 1.1, q.y * 9.0)) * 0.6 + n21(vec2(q.x * 3.0, q.y * 31.0)) * 0.4, line = n21(vec2(q.x * 26.0, q.y * 1.3)) * 0.65 + n21(vec2(q.x * 71.0, q.y * 2.7)) * 0.35;
        vec3 s = c * (0.76 + 0.2 * big + 0.16 * mid + 0.16 * mix(0.5, bed, k1)) * (0.94 + 0.12 * grit), w = c * (0.62 + 0.62 * mix(0.5, line, k1)) * (0.88 + 0.24 * mid), l = c * (0.66 + 0.4 * mid + 0.3 * fine);
        s *= mix(vec3(1.0), vec3(0.86, 0.9, 0.76), smoothstep(0.55, 0.8, big) * 0.5 * a.y);
        // (rain down a wall, dust on a ledge)
        float run = (1.0 - a.y) * smoothstep(0.55, 0.85, n21(vec2(q.x * 2.3, q.y * 0.16) + 13.0)); s *= 1.0 - 0.2 * run;
        c = c * (0.86 + 0.16 * mid + 0.12 * fine); c = mix(c, s, stone); c = mix(c, w, wood); c = mix(c, l, green);
        mH = (stone * (0.006 * bed + 0.003 * grit) + wood * 0.005 * line + green * 0.02 * fine) * k1; mR = 0.9 - 0.16 * wood - 0.12 * (1.0 - stone) * (1.0 - green) + 0.08 * (grit - 0.5);
        diffuseColor.rgb = c;
      }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(mR, 0.3, 1.0);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = bumped(normal, -vViewPosition, mH);");
  };
  return m;
}

let mats = null;
/**
 * The land's materials for kit.js's batches, in the Universe's toy finish (mats.js): toon (vertex colours), gem (glows
 * in its own colour), glow (neon, for the bloom). Near the camera a prop dissolves (dithered) rather than fill the screen.
 */
export function landMaterials() {
  if (mats) return mats;
  const toon = made();
  const gem = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.05, envMapIntensity: 1.5, name: "LandGem" });
  const glow = neon("#ffffff", 1.25, { vertexColors: true, name: "landglow" });
  const bubble = (m, key, gemGlow = false) => {
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      if (gemGlow) sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        { // light caught inside it: the back faces seen through the front ones, a bright rim
          vec3 gV = normalize(vViewPosition), gR = refract(-gV, normal, 0.64); float rim = pow(1.0 - clamp(abs(dot(normal, gV)), 0.0, 1.0), 3.0);
          float a = abs(fract(dot(gR, vec3(1.9, 3.7, 1.3)) * 1.3) - 0.5) * 2.0, b = abs(fract(dot(gR, vec3(-3.1, 1.7, 2.3)) * 1.7) - 0.5) * 2.0;
          totalEmissiveRadiance += vColor.rgb * (0.1 + 0.62 * a * a * a + 0.3 * b * b * b * b + 0.7 * rim); diffuseColor.rgb *= 0.55 + 0.45 * b;
        }`);
      sh.fragmentShader = sh.fragmentShader.replace("void main() {", `void main() {
        float camD = length(vViewPosition);
        if (camD < 2.2 && fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) > (camD - 0.8) / 1.4) discard;`);
    };
    m.customProgramCacheKey = () => `${key}2`;
  };
  bubble(toon, "landToon-bubble");
  bubble(gem, "landGem-bubble", true);
  mats = { toon, gem, glow };
  return mats;
}

/** A kit prop's parts: [[material kind, geometry]] at its origin (front +z, scale 1). */
export function kitOf(fn) {
  const b = new Batch();
  b.at(0, 0);
  fn(b);
  return ["toon", "gem", "glow"].map((k) => [k, b.geometry(k)]).filter(([, g]) => g);
}
const glbCache = new Map(), bakedNow = new Map(); // (bakedNow: the ones already in, to use without waiting)
/** A Universe model (a manifest prop or landmark) baked for kit.js's batches, or null. */
export function bakedModel(name) {
  if (!glbCache.has(name)) {
    glbCache.set(name, (async () => {
      await loadManifest().catch(() => {});
      const e = getManifest().props?.[name] || getManifest().landmarks?.[name];
      const g = e && (await loadGLB(fileUrl(e.file)).catch(() => null));
      if (!g) return null;
      const box = new THREE.Box3().setFromObject(g.scene), m = { parts: timed("bake", () => bakeModel(g.scene)), entry: e, box };
      bakedNow.set(name, m);
      return m;
    })());
  }
  return glbCache.get(name);
}

/**
 * A pool: one InstancedMesh holding every near chunk's instances of one shape, block by block. add(key, data) puts a
 * block in the first gap it fits (else on the end, growing the arrays when it must); remove(key) empties its slots (a
 * zero matrix draws nothing) for the next block to fill. Only the slots that changed go up to the GPU (update ranges),
 * so a chunk coming or going costs its own instances, never the pool's. data: { m: Float32Array(16 n), c?: Float32Array(3 n),
 * x?: { name: Float32Array } } (x: the shape's own instanced attributes, e.g. a tree's tint).
 */

const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3(), c4 = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** The worst time (ms) each heavy step of the land has taken (stats: what a hitch was, when there is one). */
export const SLOW = {};
export function timed(name, fn) {
  const t0 = clock(), r = fn(), ms = clock() - t0;
  if (!(SLOW[name] >= ms)) SLOW[name] = +ms.toFixed(1);
  return r;
}

export async function createScenery({ scene, meta, A, stream, ground, colliders, phone = false, build, paving, renderer }) {
  const group = new THREE.Group();
  group.name = "land-scenery";
  scene.add(group);
  const MATS = landMaterials();
  const tier = () => meta.engine?.tier ?? 3;
  const R = { // how far things reach (m), by tier
    near: () => (tier() >= 3 && !phone ? 62 : tier() === 2 ? 44 : 30), // the trees' detailed build and the small props
    folk: phone ? 140 : 220,
    village: phone ? 800 : 1300,
    grass: () => (phone ? 22 : tier() >= 3 ? 36 : 28),
  };

  await inSteps(leafSteps());
  const landmarks = createLandmarks({ group, MATS, colliders, phone, camps: A.camps, ...build });

  /* ---------- the shapes ---------- */
  const KIT = {};
  // (wild-props.js builds them; rocks and small plants are nature.js's, by way of kit.js; the dunes are the ground's own)
  const NATURAL = new Set(["fern", "mushroom", "log", "stone", "reeds", "boulder", "rockspire", "pebbles", "mesa", "redrock", "drybush", "cliff", "deadtree", "succulent", "dunerock", "darkrock", "stump", "reefrock"]);
  for (const list of Object.values(RECIPES)) for (const { k } of list) if (k !== "dune" && !KIT[k]) await breath(), (KIT[k] = [...(NATURAL.has(k) ? kitOf((b) => BUILD[k](b, 0.5)) : []), ...build.kits.prop(k)]);
  await breath();
  KIT["glb:rock"] = kitOf((b) => BUILD.rock(b)); // (the Universe's rocks: js/meta/nature.js's boulder, in the land's stone)
  { const P = palmParts("light"); KIT["glb:neonPalm"] = [["toon", mergeGeometries([partGeometry(P.trunk), partGeometry(P.frond)])]]; }
  // the Universe's trees: its species' geometry and material (trees.js), swaying in the land's own wind
  const wind = createWind({ x0: 0, z0: 0, x1: G.LAND.size[0], z1: G.LAND.size[1] });
  const still = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  still.needsUpdate = true;
  const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
  const trees = createTrees({ root: group, flora: { shared }, colliders: { circle() {} } });
  const TU = {}; // the trees' own uniforms, caught as they compile (their sun follows the day)
  const treeMats = (snow) => {
    const m = trees.materials(snow), prev = m.mat.onBeforeCompile;
    m.mat.onBeforeCompile = (sh, r) => {
      prev.call(m.mat, sh, r);
      TU.sun = sh.uniforms.uSunDir; TU.col = sh.uniforms.uSunCol; TU.night = sh.uniforms.uNightGlow;
      sh.fragmentShader = sh.fragmentShader.replace("void main() {", `void main() {
        float camD = length(vViewPosition);
        if (camD < 3.0 && fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) > (camD - 1.0) / 2.0) discard;`);
    };
    const key = m.mat.customProgramCacheKey?.() ?? "tree";
    m.mat.customProgramCacheKey = () => `${key}-land`;
    return m;
  };
  const TM = { plain: treeMats(0), snow: treeMats(0.6) };
  const TREE_GEO = {}; // species → [far, near]
  const treeGeo = (sp) => (TREE_GEO[sp] ??= speciesGeometry(sp));

  /* ---------- the pools ---------- */
  const pools = new Map(); // "kit:<k>:<part>" | "tree:<sp>:<lod>:<snow>"
  function kitPool(k, part, geo, matKey) {
    const key = `kit:${k}:${part}`;
    if (!pools.has(key)) pools.set(key, createPool(group, key, geo, MATS[matKey] ?? build.mats.MAT[matKey], { color: true, cast: matKey !== "glow" && !SMALL.has(k), receive: matKey !== "glow" }));
    return pools.get(key);
  }
  function treePool(sp, lod, snow) {
    const key = `tree:${sp}:${lod}:${snow ? 1 : 0}`;
    if (!pools.has(key)) {
      const M = snow ? TM.snow : TM.plain;
      pools.set(key, createPool(group, key, treeGeo(sp)[lod], M.mat, { extra: { aTint: 3, aShake: 4, aVar: 4 }, cast: lod === 1, depth: M.depth }));
    }
    return pools.get(key);
  }

  /* ---------- a near chunk's props, cell by cell ---------- */
  const chunks = new Map(); // piece key → { cells: [{ id, x, z, big, small, near, far: [[pool(), data]], state }], colliders: [] }
  const SNOWY = (p) => p.y > 200; // (the peaks' pines high up: snow on their boughs)
  function instanceData(list, fill) {
    const n = list.length, m = new Float32Array(n * 16), c = new Float32Array(n * 3);
    list.forEach((p, i) => fill(p, i, m, c));
    return { m, c };
  }
  function treeData(sp, list) {
    const S = SPECIES[sp];
    const n = list.length, m = new Float32Array(n * 16), tint = new Float32Array(n * 3), shake = new Float32Array(n * 4), vary = new Float32Array(n * 4);
    list.forEach((p, i) => {
      const sy = p.s * (0.92 + h01(p.x, p.z, 4) * 0.2);
      m4.compose(p4.set(p.x, p.y - 0.15, p.z), q4.setFromAxisAngle(UP, p.r), s4.set(p.s, sy, p.s)).toArray(m, i * 16);
      c4.set(S.tints[Math.floor(h01(p.x, p.z, 1) * S.tints.length)]).multiplyScalar(0.86 + h01(p.x, p.z, 2) * 0.2);
      tint[i * 3] = c4.r; tint[i * 3 + 1] = c4.g; tint[i * 3 + 2] = c4.b;
      const la = h01(p.x, p.z, 3) * TAU, lm = S.bush ? 0 : h01(p.x, p.z, 5) * 0.14;
      vary[i * 4] = Math.cos(la) * lm; vary[i * 4 + 1] = Math.sin(la) * lm; vary[i * 4 + 3] = h01(p.x, p.z, 6);
      shake[i * 4 + 3] = -99;
    });
    return { m, x: { aTint: tint, aShake: shake, aVar: vary } };
  }
  /** A near chunk's props into the pools and its solid ones into the colliders: a generator, a few ms a slice (its record
   *  is in `chunks` from the start, so a drop mid-way still takes back all it put in). */
  function* chunkJob(piece) {
    const F = piece.facts, cells = Array.from({ length: CELLS * CELLS }, (_, k) => ({ id: `${piece.key}|${k}`, x: piece.x0 + ((k % CELLS) + 0.5) * CELL, z: piece.z0 + (Math.floor(k / CELLS) + 0.5) * CELL, small: [], big: [], near: [], far: [], state: "new" }));
    const rec = { cells, colliders: [] };
    chunks.set(piece.key, rec);
    const byCell = new Map();
    let t0 = clock();
    for (const p of F.props) {
      if (clock() - t0 > 2) { yield; t0 = clock(); }
      const k = Math.min(CELLS - 1, Math.floor((p.x - piece.x0) / CELL)) + Math.min(CELLS - 1, Math.floor((p.z - piece.z0) / CELL)) * CELLS;
      if (!byCell.has(k)) byCell.set(k, new Map());
      const m = byCell.get(k), key = p.k.startsWith("tree:") ? `${p.k}:${SNOWY(p) ? 1 : 0}` : p.k;
      (m.get(key) ?? m.set(key, []).get(key)).push(p);
      // the solid ones: a collider while the chunk is near
      if (p.b) {
        const tree = p.k.startsWith("tree:"), sp = tree ? p.k.slice(5) : null, top = tree ? (SPECIES[sp]?.H ?? 6) * p.s : Math.max(2.4, p.b * 3.2);
        rec.colliders.push(colliders.circle({ x: p.x, z: p.z, r: tree ? 0.32 * p.s : p.b, y0: p.y - 2, y1: p.y + top, walk: false, wall: true, tag: tree ? "tree" : "land:prop" }));
      }
    }
    for (const [k, kinds] of byCell) {
      const cell = cells[k];
      if (clock() - t0 > 2) { yield; t0 = clock(); }
      for (const [key, list] of kinds) {
        if (key.startsWith("tree:")) {
          const [, sp, snow] = key.split(":"), S = SPECIES[sp];
          if (!S) continue;
          const d = treeData(sp, list);
          cell.near.push([() => treePool(sp, 1, snow === "1"), d]);
          cell.far.push([() => treePool(sp, 0, snow === "1"), d]);
          continue;
        }
        const kit = KIT[key];
        if (!kit) continue;
        const tinted = key === "coral" || key === "tent";
        const d = instanceData(list, (p, i, m, c) => {
          m4.compose(p4.set(p.x, p.y - (key === "voidrock" ? -h01(p.x, p.z, 8) * 2.5 : 0.05), p.z), q4.setFromAxisAngle(UP, p.r), s4.set(p.s, p.s, p.s)).toArray(m, i * 16);
          if (tinted) c4.set(key === "coral" ? ["#e2938a", "#e6b06e", "#8fc4b4", "#b698c8"][i % 4] : REGION_TINT[G.regionAt(p.x, p.z)] || "#ffffff");
          else c4.setScalar(0.88 + h01(p.x, p.z, 5) * 0.24);
          c[i * 3] = c4.r; c[i * 3 + 1] = c4.g; c[i * 3 + 2] = c4.b;
        });
        for (const [part, geo] of kit) (SMALL.has(key) ? cell.small : cell.big).push([() => kitPool(key, part, geo, part), d]);
      }
    }
    for (const cell of cells) {
      for (const [pool, d] of cell.big) pool().add(`${cell.id}|b`, d);
      cell.state = null; // (ready: rebalance shows its trees and small props as near or far)
    }
  }
  const jobs = new Map(); // piece key → the chunk's job, on its way
  function chunkDrop(piece) {
    const rec = chunks.get(piece.key);
    if (!rec) return;
    chunks.delete(piece.key);
    for (const c of rec.colliders) colliders.remove(c);
    for (const cell of rec.cells) for (const set of [cell.big, cell.small, cell.near, cell.far]) for (const [pool] of set) pool().remove(`${cell.id}|${set === cell.big ? "b" : set === cell.small ? "s" : set === cell.near ? "n" : "f"}`);
  }
  // each cell: near (the trees' detailed build and the small props) or not (the trees' lighter build)
  let fx = 0, fz = 0;
  function rebalance(max = 24) { // (a couple of dozen cells a call: four calls a second keep up with any flight)
    const nearR = R.near();
    let n = 0;
    for (const rec of chunks.values()) for (const cell of rec.cells) {
      const d = Math.hypot(cell.x - fx, cell.z - fz) - CELL * 0.71, state = d < nearR ? "near" : "far";
      if (cell.state === "new" || state === cell.state || n >= max) continue;
      n++;
      cell.state = state;
      for (const [pool, d2] of cell.near) state === "near" ? pool().add(`${cell.id}|n`, d2) : pool().remove(`${cell.id}|n`);
      for (const [pool, d2] of cell.far) state === "far" ? pool().add(`${cell.id}|f`, d2) : pool().remove(`${cell.id}|f`);
      for (const [pool, d2] of cell.small) state === "near" ? pool().add(`${cell.id}|s`, d2) : pool().remove(`${cell.id}|s`);
    }
  }

  /* ---------- the far forest: the same trees as pictures of themselves, from each 512 m tile, out to the haze ---------- */
  await breath();
  const farTrees = createFarTrees({ renderer, group, trees, uMask: stream.maskUniform, chunk: CHUNK, chunks: Math.ceil(G.LAND.size[0] / CHUNK) });
  const farJobs = new Map(), FAR_KEEP = phone ? 0.4 : 0.8; // tile key → generator; the share of the trees it shows

  /* ---------- grass round you: clumps bending in the wind, two fields (one fills while the other shows) ---------- */
  const GRASS = { // region → [chance a clump grows, scale, root colour, tip colour]
    meadows: [0.9, 1, "#5aa83a", "#b0e468"], lakes: [0.75, 0.9, "#4e9e3a", "#a8dc66"], whisperwood: [0.45, 0.8, "#2e6e32", "#6aa848"],
    mire: [0.5, 1.1, "#4a5a2a", "#a0a860"], hashrock: [0.2, 0.7, "#5a5a7a", "#a8a0d0"], reef: [0.25, 0.9, "#a89a5a", "#e8dca0"],
    gorge: [0.15, 0.7, "#8a6a3a", "#d8b070"], ruins: [0.3, 0.8, "#4a5a3a", "#9aa070"], spires: [0.15, 0.7, "#2a5a5a", "#6ab8b0"],
  };
  // a field's crop as grass: [height ×, root, tip] (false: bare earth)
  const FIELD_GRASS = { wheat: [1.6, "#8a7434", "#dcb95c"], barley: [1.4, "#85803e", "#d9c583"], young: [0.8, "#4c6c30", "#93aa58"], poppies: [1, "#4a7034", "#94b04e"], plough: false, clover: [0.7, "#4c7a38", "#9cbc6a"] };
  const grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  grassMat.name = "LandGrass";
  grassMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${WIND_GLSL}\nattribute vec3 aRoot; attribute vec3 aTip;`)
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = max(mix(aRoot, aTip, color.r), 0.004) * (0.72 + 0.4 * color.r);").replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(normal + vec3(0.0, 1.4, 0.0));")
      .replace(
        "#include <project_vertex>",
        `vec4 wp = instanceMatrix * vec4(transformed, 1.0);
vec2 w = windAt(wp.xz);
float up = max(0.0, transformed.y);
wp.xz += w * up * up * 0.7;
wp.y -= dot(w, w) * up * up * 0.15;
vec4 mvPosition = viewMatrix * modelMatrix * wp;
gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  grassMat.customProgramCacheKey = () => "landGrass3";
  await breath();
  const lawn = !phone && tier() >= 2 ? createLawn({ group, shared, tier: tier(), ground, paving, villages: A.villages }) : null; // (then the clumps are the fields' crops alone)
  const GCAP = phone ? 2600 : lawn ? 5600 : tier() >= 3 ? 8000 : 4800;
  const PCAP = phone ? 700 : 2200, POPPY = [new THREE.Color("#466a30"), new THREE.Color("#e2331f")];
  const sown = (blades, GCAP, name) => {
    const g = new THREE.BufferGeometry();
    g.index = blades.index;
    for (const [k, a] of Object.entries(blades.attributes)) g.setAttribute(k, a);
    const root = new THREE.InstancedBufferAttribute(new Float32Array(GCAP * 3), 3), tip = new THREE.InstancedBufferAttribute(new Float32Array(GCAP * 3), 3);
    g.setAttribute("aRoot", root);
    g.setAttribute("aTip", tip);
    const mesh = new THREE.InstancedMesh(g, grassMat, GCAP);
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, root, tip };
  };
  const blades = lawn ? cropGeo() : clumpGeo(6, 3, 4242), petals = poppyGeo();
  const fields = [0, 1].map(() => ({ ...sown(blades, GCAP, "land-grass"), poppies: sown(petals, PCAP, "land-poppies") }));
  let front = 0, grassAt = null, grassJob = null;
  function* sowGrass(cx, cz, f) {
    const r = R.grass(), cr = new THREE.Color(), ct = new THREE.Color();
    const floors = floorsNear(cx, cz, r);
    let n = 0, pn = 0, s = (Math.floor(cx / 4) * 73856093) ^ (Math.floor(cz / 4) * 19349663), t0 = clock();
    const rr = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let k = 0; k < GCAP * 2 && n < GCAP; k++) {
      const a = rr() * TAU, d = Math.sqrt(rr()) * r, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const look = GRASS[G.regionAt(x, z)];
      // (thinning out toward the edge of what's sown: no ring where it ends)
      if (!look || rr() > look[0] * (1 - (d / r) ** 3) || !ground.walkable(x, z) || G.insideWall(x, z) > -3 || G.waterAt(x, z) || G.roadGap(x, z) < 0.6 || onFloor(floors, x, z, 0.25)) continue;
      const y = ground.groundAt(x, z);
      if (y > 210) continue; // (no grass in the snow)
      const fi = fieldAt(x, z), crop = fi >= 0 ? FIELD_GRASS[FIELDS[fi][0]] : null; // (in a field: its crop)
      const poppy = fi >= 0 && FIELDS[fi][0] === "poppies";
      if (poppy && pn < PCAP && rr() < 0.75 * (0.35 + G.hash(Math.floor(x / 7), Math.floor(z / 7), 9))) { // (in drifts)
        const sc = 0.85 + rr() * 0.5, l = 0.85 + rr() * 0.3, P = f.poppies;
        m4.compose(p4.set(x, y - 0.03, z), q4.setFromAxisAngle(UP, rr() * TAU), s4.set(sc, sc, sc));
        P.mesh.setMatrixAt(pn, m4), P.root.setXYZ(pn, POPPY[0].r, POPPY[0].g, POPPY[0].b), P.tip.setXYZ(pn, POPPY[1].r * l, POPPY[1].g * l * (0.7 + rr() * 0.9), POPPY[1].b * l), pn++;
      }
      if (crop === false || (lawn && (!crop || poppy || FIELDS[fi][0] === "clover"))) continue; // (a plowed field: bare)
      const sc = look[1] * (crop ? crop[0] : 1) * (0.7 + rr() * 0.7);
      m4.compose(p4.set(x, y - 0.03, z), q4.setFromAxisAngle(UP, rr() * TAU), s4.set(sc, sc, sc));
      f.mesh.setMatrixAt(n, m4);
      const l = 0.86 + rr() * 0.26;
      cr.set(crop ? crop[1] : look[2]).multiplyScalar(l);
      ct.set(crop ? crop[2] : look[3]).multiplyScalar(l);
      f.root.setXYZ(n, cr.r, cr.g, cr.b);
      f.tip.setXYZ(n, ct.r, ct.g, ct.b);
      n++;
      if ((k & 63) === 0 && clock() - t0 > 1.2) { yield; t0 = clock(); }
    }
    f.mesh.count = n, f.poppies.mesh.count = pn;
    for (const m of [f, f.poppies]) m.mesh.instanceMatrix.needsUpdate = m.root.needsUpdate = m.tip.needsUpdate = true;
  }

  /* ---------- villages: built when you come within a kilometre or so, let go further out ---------- */
  const villages = new Map(), builder = createVillages({ group, ground, colliders, ...build }); // id → { group, colliders, dispose } | { pending }
  async function buildVillage(v) {
    const job = builder.build(v);
    for (;;) { const r = timed("village", () => job.next()); if (r.done) return r.value; await new Promise((ok) => requestAnimationFrame(ok)); } // (a house a frame)
  }

  /* ---------- folk: townsfolk and villagers going about the day (real Sendlings, folk.js; the named ones are the Universe's NPCs) ---------- */
  // the nearest few dozen walk, as the game's own Sendlings in their coat colours: three draws (two strides of the
  // Sendling's own walk, taken in turn as they go, and standing while they linger). A villager has a round (land.js
  // villagePlan: the well, a door, the market stall, a garden gate) and goes from stop to stop, lingering at each; the
  // townsfolk stroll about their street.
  const FOLK_MAX = phone ? 24 : 48;
  const folkSets = ["walkA", "walkB", "stand"].map((pose) => {
    const f = createFolk({ cap: FOLK_MAX, pose, detail: "near", name: "land-folk", moving: true, shadow: true });
    f.count = 0;
    group.add(f.group);
    return f;
  });
  const FOLK = [...(A.plan?.folk ?? []), ...(A.villages ?? []).flatMap((v) => v.folk)].map((f) => ({ ...f, hx: f.x, hz: f.y, px: f.x, pz: f.y, tx: f.x, tz: f.y, wait: h01(f.x, f.y, 3) * 3, ry: 0, bob: 0, col: folkColors(f.color ?? "#9ee81f", Math.round(f.x * 7 + f.y)), d: 0, leg: 0 }));
  const folkOn = [];
  function folkPick(x, z) { // four times a second: who's near enough to walk
    folkOn.length = 0;
    for (const f of FOLK) if (Math.abs(f.hx - x) < R.folk && Math.abs(f.hz - z) < R.folk) (f.d = Math.hypot(f.hx - x, f.hz - z)), folkOn.push(f);
    folkOn.sort((a, b) => a.d - b.d);
    if (folkOn.length > FOLK_MAX) folkOn.length = FOLK_MAX;
  }
  function folkStep(dt, x, z) {
    const n = [0, 0, 0];
    for (let i = 0; i < folkOn.length; i++) {
      const f = folkOn[i];
      f.wait -= dt;
      const dx = f.tx - f.px, dz = f.tz - f.pz, d = Math.hypot(dx, dz);
      if (d > 0.1) {
        const st = Math.min(d, 1.3 * dt);
        f.px += (dx / d) * st; f.pz += (dz / d) * st;
        f.ry = Math.atan2(dx, dz);
        f.bob += dt * 9;
      } else if (f.wait <= 0) {
        if (f.stops?.length > 1) { // the next stop on its round (a step aside if you stand there)
          f.leg = (f.leg + 1) % f.stops.length;
          const [sx, sz] = f.stops[f.leg], j = Math.random() * TAU, nx = sx + Math.cos(j) * 0.8, nz = sz + Math.sin(j) * 0.8;
          if (Math.hypot(nx - x, nz - z) > 2) (f.tx = nx), (f.tz = nz);
          f.wait = 4 + Math.random() * 8;
        } else {
          const a = Math.random() * TAU, r = Math.random() * f.r, nx = f.hx + Math.cos(a) * r, nz = f.hz + Math.sin(a) * r;
          if (ground.walkable(nx, nz) && Math.hypot(nx - x, nz - z) > 2) (f.tx = nx), (f.tz = nz);
          f.wait = 2 + Math.random() * 5;
        }
      }
      // a stride by the step they're on (walking), or standing
      const set = d > 0.1 ? (Math.sin(f.bob) > 0 ? 0 : 1) : 2, j = n[set]++, F = folkSets[set];
      F.put(j, f.px, ground.groundAt(f.px, f.pz) + (d > 0.1 ? Math.abs(Math.sin(f.bob)) * 0.04 : 0), f.pz, f.ry, 1.25);
      F.colors(j, f.col);
    }
    folkSets.forEach((F, k) => ((F.count = n[k]), F.flush()));
  }

  /* ---------- the stream's pieces in and out ---------- */
  const off = stream.on(({ type, state, piece }) => {
    if (type === "near") (state === "ready" ? jobs.set(piece.key, chunkJob(piece)) : (jobs.delete(piece.key), timed("chunkDrop", () => chunkDrop(piece))));
    else if (state === "ready") farJobs.set(piece.key, { piece, job: A.treesJob(piece.x0, piece.z0, piece.L.size, FAR_KEEP) });
    else { farJobs.delete(piece.key); farTrees.remove(piece.key); }
  });
  for (const p of [...stream.built()]) if (p.L.level === 2) await inSteps(chunkJob(p)); else farJobs.set(p.key, { piece: p, job: A.treesJob(p.x0, p.z0, p.L.size, FAR_KEEP) });

  let slow = 0, vilT = 0, building = 0;
  const sun = new THREE.Vector3(0.4, 0.8, 0.3);
  function update(dt, t, x, z, camera) {
    lawn?.update(x, z, camera, dt);
    fx = x; fz = z;
    wind.update(Date.now(), t);
    trees.update(t);
    const st = meta.daynight?.state ?? meta.landSky;
    if (st && TU.sun) { TU.sun.value.copy(st.keyDir); TU.col.value.copy(st.keyCol).multiplyScalar(0.35); TU.night.value = 0.04 + 0.5 * st.night; }
    else if (TU.sun) TU.sun.value.copy(sun);
    // the near chunks' props coming in: a few ms a frame, nearest first
    if (jobs.size) {
      const until = clock() + 2.5;
      let best = null, bd = Infinity;
      for (const [k, j] of jobs) { const r = chunks.get(k), d = r ? Math.hypot(r.cells[5].x - x, r.cells[5].z - z) : 0; if (d < bd) (bd = d), (best = k); }
      while (best && clock() < until) {
        const r = timed("chunkProps", () => jobs.get(best).next());
        if (r.done) { jobs.delete(best); rebalance(CELLS * CELLS); best = null; }
      }
    }
    if ((slow -= dt) <= 0) { slow = 0.1; timed("rebalance", () => rebalance()); folkPick(x, z); }
    // the far forest, a slice a frame
    for (const [k, c] of farJobs) {
      const t0 = clock();
      let r = c.job.next();
      while (!r.done && clock() - t0 < 1.2) r = c.job.next();
      if (r.done) { farJobs.delete(k); timed("farTrees", () => farTrees.add(c.piece.key, r.value)); }
      break;
    }
    // the grass: sown afresh round you when you've walked on a way
    if (!grassJob && (!grassAt || Math.hypot(x - grassAt[0], z - grassAt[1]) > R.grass() * 0.3)) { grassAt = [x, z]; grassJob = sowGrass(x, z, fields[1 - front]); }
    if (grassJob && grassJob.next().done) { grassJob = null; front = 1 - front; fields.forEach((f, k) => (f.mesh.visible = f.poppies.mesh.visible = k === front)); }
    // villages near you, built one at a time
    if ((vilT -= dt) <= 0) {
      vilT = 0.5;
      for (const v of A.villages ?? []) {
        const d = Math.hypot(v.x - x, v.y - z), has = villages.get(v.id);
        if (!has && d < R.village && !building) {
          building++;
          villages.set(v.id, { pending: true });
          buildVillage(v).then((r) => { building--; const cur = villages.get(v.id); if (cur?.pending) villages.set(v.id, r); else (r.dispose(), r.colliders.forEach((c) => colliders.remove(c))); }, (e) => { building--; villages.delete(v.id); console.error("a village could not be built", e); });
        } else if (has && !has.pending && d > R.village * 1.25) {
          has.dispose();
          for (const c of has.colliders) colliders.remove(c);
          villages.delete(v.id);
        } else if (has?.pending && d > R.village * 1.25) villages.delete(v.id);
      }
    }
    for (const v of villages.values()) v.update?.(x, z);
    folkStep(dt, x, z);
    landmarks.update(dt, x, z);
    flushPools();
  }
  function stats() {
    let instances = 0, calls = 0, bytes = 0;
    for (const p of [...pools.values(), farTrees.pool]) { instances += p.count; if (p.count) calls++; bytes += p.bytes(); }
    const lm = landmarks.stats();
    return { slow: { ...SLOW }, pools: pools.size, calls: calls + lm.calls, instances, chunks: chunks.size, villages: [...villages.values()].filter((v) => !v.pending).length, far: farTrees.pool.count, grass: fields[front].mesh.count, folk: folkOn.length, landmarks: lm, mb: +(bytes / 1048576).toFixed(1) };
  }
  /** Every material this draws with, in a hidden group for the renderer to compile now (behind the loading), not when a
   *  snowy pine or a new prop first comes into view (a compile is a long frame). Returns the group to drop after. */
  // (shown for a frame, a speck at your feet, so the shadow pass compiles its own programs for them too)
  function warm(x = 0, y = -50, z = 0) {
    const g = new THREE.Group(), speck = new THREE.Matrix4().compose(p4.set(x, y, z), q4.identity(), s4.set(1e-4, 1e-4, 1e-4));
    const add = (m, depth = null) => { m.setMatrixAt(0, speck); m.frustumCulled = false; m.castShadow = true; if (depth) m.customDepthMaterial = depth; g.add(m); return m; };
    for (const M of [TM.plain, TM.snow]) for (const geo of treeGeo("pine")) {
      const tg = new THREE.BufferGeometry(); // (the trees' shader reads their own instanced attributes)
      tg.index = geo.index;
      for (const [k, a] of Object.entries(geo.attributes)) tg.setAttribute(k, a);
      for (const [k, n] of [["aTint", 3], ["aShake", 4], ["aVar", 4]]) tg.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n), n));
      add(new THREE.InstancedMesh(tg, M.mat, 1), M.depth);
    }
    const box = new THREE.BoxGeometry();
    for (const k of ["toon", "gem", "glow"]) add(new THREE.InstancedMesh(box, MATS[k], 1)).setColorAt(0, c4.set("#ffffff"));
    group.add(g);
    return g;
  }
  /** Trees that stand wherever the land's own scatter leaves room (the Citadel's lawns): always whole. */
  function plant(key, list) {
    const kinds = new Map();
    for (const p of list) (kinds.get(p.sp) ?? kinds.set(p.sp, []).get(p.sp)).push(p);
    for (const [sp, l] of kinds) treePool(sp, phone ? 0 : 1, false).add(key, treeData(sp, l));
  }
  return {
    group,
    update,
    plant,
    lawn,
    stats,
    warm,
    trees,
    dispose() {
      off();
      for (const p of stream.built()) if (p.L.level === 2) chunkDrop(p);
      for (const v of villages.values()) if (!v.pending) { for (const c of v.colliders) colliders.remove(c); v.dispose(); }
      landmarks.dispose();
      lawn?.dispose();
      farTrees.dispose();
      scene.remove(group);
    },
  };
}
