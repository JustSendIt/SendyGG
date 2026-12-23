// Neon on the vehicles (UNIVERSE.md §4): every car, jet ski, snowmobile, mountain bike and motorbike wears an underglow
// (a pool of its colour on the ground or the water under it) and neon tubes along its sills and edges, in the toy
// line's neon, faint by day and bright at night like the islands' trims. One material per colour, shared by every
// vehicle wearing it (the models are clones: they share them too); `setNight(k)` (world.js, every frame, from
// daynight.js's `night`) sets them all at once. Works in Node (the tests build the models): no canvas, the pool's
// fall-off is a DataTexture.
//
//   underglow(root, { w, l, y, z, color, sides: true, ends: true, r })   tubes along the sills and ends, a pool under it
//   neonTube(color) / neonPool(color)                                    the shared materials (a model's own trims)
//   setNight(k)                                                          0 by day … 1 at night (and the buildings' clock)
//   fxify(mat)                                                           a baked building's moving parts and window rooms
import * as THREE from "three";

export const NEON = { day: 0.22, glow: 3.2, pool: 0.55 }; // by day (of the night's), the tubes' HDR boost, the pool's opacity at night
const tubes = new Map(), pools = new Map();
let night = -1;

/** A neon tube's material in `color`: drawn brighter than 1 at night (the bloom picks it out). */
export function neonTube(color) {
  if (tubes.has(color)) return tubes.get(color);
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
  m.name = `Neon_vehicle_${color.replace("#", "")}`;
  m.userData.base = new THREE.Color(color);
  tubes.set(color, m);
  tint(m, night < 0 ? 0 : night);
  return m;
}
let fall = null;
function falloff() {
  if (fall) return fall;
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5, dy = (y + 0.5) / n - 0.5;
      // a rounded rectangle's soft edge: full under the middle, gone at the plane's rim
      const d = Math.max(0, Math.hypot(Math.max(0, Math.abs(dx) - 0.18), Math.max(0, Math.abs(dy) - 0.18)) / 0.32);
      const a = Math.max(0, 1 - d) ** 2;
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  fall = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  fall.needsUpdate = true;
  return fall;
}
/** The pool's material in `color`: additive, soft-edged, no depth written (it lies on what's under the vehicle). */
export function neonPool(color) {
  if (pools.has(color)) return pools.get(color);
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), map: falloff(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 });
  m.name = `NeonPool_${color.replace("#", "")}`;
  pools.set(color, m);
  pool(m, night < 0 ? 0 : night);
  return m;
}
const tint = (m, k) => m.color.copy(m.userData.base).multiplyScalar((NEON.day + (1 - NEON.day) * k) * NEON.glow * (0.55 + 0.45 * k));
const pool = (m, k) => (m.opacity = NEON.pool * (0.12 + 0.88 * k));

/** How much brighter the buildings' lit windows, lamps and neon signs (bake.js) burn at night than by day. */
export const BUILDING_NIGHT = 1.45;
const lit = new Set();
const lift = (m, k) => m.color.copy(m.userData.dayColor).multiplyScalar(1 + (BUILDING_NIGHT - 1) * k);
/** A building's shared neon material, to light up at night (its colour by day is kept as it is). */
export function nightLit(m) {
  if (lit.has(m)) return m;
  m.userData.dayColor = m.color.clone();
  lit.add(m);
  lift(m, night < 0 ? 0 : night);
  return m;
}

/** Every vehicle's neon, and the buildings' lit windows and lamps, to the sky's darkness, k 0 (day) … 1 (night). Cheap when nothing changed. */
export function setNight(k) {
  tickFx();
  k = Math.max(0, Math.min(1, Number(k) || 0));
  if (Math.abs(k - night) < 0.004) return;
  night = k;
  for (const m of tubes.values()) tint(m, k);
  for (const m of pools.values()) pool(m, k);
  for (const m of lit) lift(m, k);
}
export const nightNow = () => Math.max(0, night);

let G = null;
const geos = () =>
  (G ??= {
    tube: new THREE.CylinderGeometry(1, 1, 1, 6, 1).rotateX(Math.PI / 2), // along z
    pool: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  });

/**
 * An underglow on a vehicle (its own frame: +z forward, y up, its ground at y 0): neon tubes `w` m apart along its
 * sills (`l` long, at height `y`, centred on z), across its ends, and a pool of the colour on the ground under it.
 * Answers the group (named "neon").
 */
export function underglow(root, { w, l, y = 0.12, z = 0, color, sides = true, ends = true, r = 0.022, poolY = 0.03, poolW = null, poolL = null }) {
  const g = new THREE.Group();
  g.name = "neon";
  const m = neonTube(color), G = geos();
  const add = (x, yy, zz, len, rotY = 0) => {
    const t = new THREE.Mesh(G.tube, m);
    t.scale.set(r, r, len);
    t.position.set(x, yy, zz);
    t.rotation.y = rotY;
    g.add(t);
  };
  if (sides) for (const sx of [-1, 1]) add((sx * w) / 2, y, z, l);
  if (ends) for (const sz of [-1, 1]) add(0, y, z + (sz * l) / 2, w * 0.86, Math.PI / 2);
  const p = new THREE.Mesh(G.pool, neonPool(color));
  p.scale.set(poolW ?? w * 1.9, 1, poolL ?? l * 1.35);
  p.position.set(0, poolY, z);
  p.renderOrder = 2;
  p.name = "neonPool";
  g.add(p);
  root.add(g);
  return g;
}

// --- the buildings' idle motion and window rooms (bake.js) -----------------------------------------------------------
// A baked landmark's parts that move (its `_Fx<Kind>` nodes: a flag, a windmill, a crystal, a sign, a neon star) and its
// windows' panes carry `fx` = (pivot x, y, z in cm, kind) per vertex, in the mesh's own frame; every other vertex 0. The
// vertex shader moves them on one shared clock (no mixer, no draw call: they are in the body's meshes), and behind each
// pane the fragment shader draws a lit room by ray-casting into a box (interior mapping: no texture, no geometry). Each
// room's size, colours, picture and lamp come from a hash of the pane's centre, so neighbours differ and nothing flickers.
// Kinds: 1 spin about up (with a hover), 2 spin about the front (a fan), 3 bob and rock, 4 wave (a flag along +x from
// its pole), 5 pulse (breathe and glow), 9 a window's pane.

/** The clock every building's shader reads (seconds; it stops while the player asked for less motion). */
export const FX_TIME = { value: 0 };
let motionQuery;
function tickFx() {
  const doc = globalThis.document?.documentElement;
  motionQuery ??= globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
  if (doc?.classList.contains("motion-off") || motionQuery?.matches) return;
  FX_TIME.value = ((globalThis.performance?.now() ?? 0) / 1000) % 3600;
}

const FX_HEAD = /* glsl */ `
uniform float fxTime;
varying vec4 vFx;
varying vec3 vFxPos;
varying vec3 vFxRay;
varying vec3 vFxN;
float fxHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
`;
const FX_VERT = /* glsl */ `
attribute vec4 fx;
vec2 fxRot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
void fxMove(inout vec3 p, inout vec3 n) {
  float k = fx.w;
  if (k < 0.5 || k > 5.5) return;
  vec3 c = fx.xyz * 0.01;
  float ph = fxHash(c) * 6.2832, t = fxTime;
  if (k < 1.5) {
    float a = t * 1.1 + ph;
    p.xz = c.xz + fxRot(p.xz - c.xz, a); n.xz = fxRot(n.xz, a);
    p.y += 0.12 * sin(t * 1.7 + ph);
  } else if (k < 2.5) {
    float a = t * 2.2 + ph;
    p.xy = c.xy + fxRot(p.xy - c.xy, a); n.xy = fxRot(n.xy, a);
  } else if (k < 3.5) {
    float a = 0.07 * sin(t * 1.3 + ph);
    p.xy = c.xy + fxRot(p.xy - c.xy, a); n.xy = fxRot(n.xy, a);
    p.y += 0.2 * sin(t * 1.9 + ph);
  } else if (k < 4.5) {
    float s = abs(p.x - c.x), w = t * 4.2 - s * 2.4 + ph;
    p.z += 0.16 * s * sin(w);
    n.x -= 0.16 * (sin(w) - s * 2.4 * cos(w)) * n.z;
    n = normalize(n);
  } else {
    p = c + (p - c) * (1.0 + 0.07 * sin(t * 3.1 + ph));
  }
}
`;
const FX_ROOM = /* glsl */ `
vec3 fxRoom(vec3 glow) {
  // (an edge sample's varyings can be anything: a zero vector never reaches normalize, no pow base goes below 0, or a
  // NaN here is smeared over the whole screen by the bloom: the same as the Holo Moon's washes, ac23f0b)
  if (dot(vFxN, vFxN) < 1e-8 || dot(vFxRay, vFxRay) < 1e-8) return glow;
  vec3 N = normalize(vFxN), rd = normalize(vFxRay);
  float rin = clamp(-dot(rd, N), -1.0, 1.0);
  if (rin < 0.03 || abs(N.y) > 0.6) return glow;
  vec3 U = normalize(vec3(N.z, 0.0, -N.x));
  vec3 rel = vFxPos - vFx.xyz;
  float u0 = dot(rel, U), v0 = rel.y, ru = dot(rd, U), rv = rd.y;
  float h = fxHash(vFx.xyz);
  float D = 2.2 + 1.6 * h, Wh = 1.25 + 0.6 * fract(h * 7.31), Fl = -1.35, Ce = 1.45;
  float tw = D / rin;
  float tu = ru > 0.0 ? (Wh - u0) / ru : ru < 0.0 ? (-Wh - u0) / ru : 1e5;
  float tv = rv > 0.0 ? (Ce - v0) / rv : rv < 0.0 ? (Fl - v0) / rv : 1e5;
  float tm = min(tw, min(tu, tv));
  vec2 q = vec2(u0 + ru * tm, v0 + rv * tm);
  float dep = rin * tm;
  vec3 wall = mix(vec3(0.95, 0.86, 0.72), vec3(0.76, 0.86, 1.0), step(0.5, fract(h * 3.7)));
  wall = mix(wall, vec3(0.98, 0.8, 0.9), step(0.8, fract(h * 5.3)));
  vec3 c;
  if (tm == tw) {
    c = wall * 0.85;
    vec2 pic = abs(q - vec2((fract(h * 11.0) - 0.5) * Wh, 0.35));
    if (pic.x < 0.38 && pic.y < 0.27) c = mix(vec3(0.25, 0.9, 0.55), vec3(1.0, 0.5, 0.8), fract(h * 17.0));
    if (q.y < Fl + 0.72 && abs(q.x) < Wh * 0.55) c = vec3(0.36, 0.24, 0.44);
  } else if (tm == tv) c = rv < 0.0 ? vec3(0.44, 0.31, 0.22) * (0.82 + 0.18 * step(0.5, fract((q.x + dep) * 1.6))) : wall * 1.12;
  else c = wall * 0.72;
  vec3 hit = vec3(q.x, q.y, dep) - vec3(0.0, Ce - 0.25, D * 0.45);
  float lit = 0.32 + 0.95 / (1.0 + 0.35 * dot(hit, hit));
  float on = mix(0.22, 1.0, step(0.16, fract(h * 23.0)));
  float peak = max(max(glow.r, glow.g), max(glow.b, 1e-3));
  vec3 room = c * lit * on * (glow / peak) * peak * 1.08;
  return mix(room, glow * 0.55 + vec3(0.1, 0.13, 0.18), pow(clamp(1.0 - rin, 0.0, 1.0), 3.0) * 0.55);
}
`;

/**
 * A baked building's material, shader-moved: its `fx` vertices turn, bob, wave or pulse on FX_TIME, and (on a neon
 * material: the lit panes are neon) a pane's vertices show a room. Its own patch (the toy rim) runs first. Idempotent.
 */
export function fxify(mat) {
  if (mat.userData.fx) return mat;
  mat.userData.fx = true;
  const windows = !mat.isMeshStandardMaterial;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey.call(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.fxTime = FX_TIME;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${FX_HEAD}\n${FX_VERT}`)
      .replace("#include <color_vertex>", `#include <color_vertex>\n#ifdef USE_COLOR\nif (fx.w > 4.5 && fx.w < 5.5) vColor.rgb *= 1.0 + 0.55 * sin(fxTime * 3.1 + fxHash(fx.xyz * 0.01) * 6.2832);\n#endif`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        { vec3 fxN0 = vec3(0.0, 1.0, 0.0); fxMove(transformed, fxN0); }
        vFx = vec4(fx.xyz * 0.01, fx.w > 8.5 ? 1.0 : 0.0);
        vFxPos = transformed;
        vFxN = normal;
        vFxRay = transpose(mat3(modelMatrix)) * ((modelMatrix * vec4(transformed, 1.0)).xyz - cameraPosition);`,
      );
    if (mat.isMeshStandardMaterial) sh.vertexShader = sh.vertexShader.replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n{ vec3 fxP0 = position; fxMove(fxP0, objectNormal); }");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${FX_HEAD}\n${windows ? FX_ROOM : ""}`);
    if (windows) sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\nif (vFx.w > 0.5) diffuseColor.rgb = fxRoom(diffuseColor.rgb);");
  };
  mat.customProgramCacheKey = () => `${prevKey}|fx${windows ? "w" : ""}`;
  return mat;
}
