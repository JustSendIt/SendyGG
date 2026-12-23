// Materials in Sendy's toy finish: flat PBR colours, a glossy coat, and a
// fresnel rim in the family colour (the toy line's neon edge, view-dependent,
// so it wraps every silhouette from any angle). `Neon_` materials are unlit and
// brighter than 1, which is what the bloom picks out.
//
// Static parts carry their colour per vertex (one material for a whole
// building or island), so a landmark is one or two draw calls.
import * as THREE from "three";
import { glowRGB } from "./building-neon.js";

export const PAL = {
  void: "#040604",
  ink: "#141a12",
  ink2: "#1d2719",
  lime: "#9ee81f",
  acid: "#c6f000",
  gold: "#ffb340",
  diamond: "#9fe0ff",
  magenta: "#ff2bd6",
  cyan: "#00e5ff",
  pink: "#ff7bd5",
  orange: "#ff8a3d",
  cream: "#fff4dc",
  white: "#f4f6f0",
};

/** Pink or magenta, by hue (a bright HDR violet isn't): red leads, blue well up, green well under both (linear r, g, b). */
const pinkRGB = (r, g, b) => {
  const p = Math.max(r, g, b);
  return p > 0 && r / p > 0.55 && b / p > 0.35 && g < Math.min(r, b) * 0.75;
};
/** Pink or magenta (a colour, or anything THREE.Color takes). */
export function isPink(c) {
  const k = c?.isColor ? c : new THREE.Color(c);
  return pinkRGB(k.r, k.g, k.b);
}

// The worlds' lights are white, not pink (the owner, 2026-12-05): world.js turns this on for Sendy Universe and the
// Crystal Palace (a land keeps its own); the worlds' own lights pass their colours through glowColor() and whitenNeon().
// Characters, creatures, vehicles and what they wear keep theirs.
let whiteNeon = false;
export const setWhiteNeon = (on) => void (whiteNeon = Boolean(on));
/** c, or white if it's pink and the world's lights are white. */
export const glowColor = (c) => (whiteNeon && isPink(c) ? PAL.white : c);
const WHITE = new THREE.Color(PAL.white);
const WHITE_PEAK = Math.max(WHITE.r, WHITE.g, WHITE.b);
/** Sets a pink colour (r, g, b, linear) to white as bright as it was (liftNeon may have lifted it into HDR); null if not pink. */
function whiteOf(r, g, b) {
  if (!pinkRGB(r, g, b)) return null;
  const k = Math.max(r, g, b) / WHITE_PEAK;
  return [WHITE.r * k, WHITE.g * k, WHITE.b * k];
}
/**
 * The pink neon under root burns white (when the world's lights are white): `Neon_*` materials (a shared one gets one
 * white copy) and the vertex colours of all-neon meshes (merged trims, rails, glows).
 */
export function whitenNeon(root) {
  if (!whiteNeon || !root) return;
  const copies = new Map();
  const isNeon = (m) => /^Neon_/i.test(m?.name ?? "");
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = [o.material].flat();
    if (!mats.some(isNeon)) return;
    const next = mats.map((m) => {
      if (!isNeon(m) || !(isPink(m.color ?? WHITE) || (m.emissive && isPink(m.emissive)))) return m;
      if (!copies.has(m)) {
        const w = m.clone();
        for (const c of [w.color, w.emissive]) {
          const to = c && whiteOf(c.r, c.g, c.b);
          if (to) c.setRGB(...to);
        }
        copies.set(m, w);
      }
      return copies.get(m);
    });
    o.material = Array.isArray(o.material) ? next : next[0];
    const col = mats.every(isNeon) ? o.geometry?.attributes?.color : null;
    if (!col) return;
    let changed = false;
    for (let i = 0; i < col.count; i++) {
      const to = whiteOf(col.getX(i), col.getY(i), col.getZ(i));
      if (to) (col.setXYZ(i, ...to), (changed = true));
    }
    if (changed) col.needsUpdate = true;
  });
}

/**
 * A building's neon all in its one colour at the one shared glow (building-neon.js glowRGB: linear [r, g, b], what the
 * part should show): `Neon_*` materials (a shared one gets one copy; a lit one carries it as its emissive at intensity
 * 1, so bake.js, with no gain of its own, bakes exactly that) and the vertex colours of all-neon meshes (over their
 * material's own multiplier, so a stand-in's 2.2× tube shows the same). The emblem token (a picture) keeps its face.
 */
export function tintNeon(root, rgb) {
  if (!root || !rgb) return;
  // a "#rrggbb" is that colour at the shared glow; nothing that isn't a number reaches a colour (a NaN neon is a black
  // screen: the bloom smears it everywhere; a World Kit world's "#ffffff" trim once did exactly that)
  if (typeof rgb === "string") rgb = /^#[0-9a-f]{6}$/i.test(rgb) ? glowRGB(rgb) : null;
  if (!Array.isArray(rgb) || rgb.length < 3 || !rgb.slice(0, 3).every(Number.isFinite)) return;
  const [r, g, b] = rgb.slice(0, 3).map((v) => Math.max(0, v)), peak = Math.max(r, g, b, 1e-4);
  const copies = new Map();
  const isNeon = (m) => /^Neon_/i.test(m?.name ?? "") && !/^Neon_token/i.test(m.name) && !m.map;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = [o.material].flat();
    if (!mats.some(isNeon)) return;
    const next = mats.map((m) => {
      if (!isNeon(m) || m.vertexColors) return m;
      if (!copies.has(m)) {
        const w = m.clone();
        if (w.emissive) {
          w.color.setRGB(r / peak, g / peak, b / peak);
          w.emissive.setRGB(r, g, b);
          w.emissiveIntensity = 1;
        } else w.color.setRGB(r, g, b);
        copies.set(m, w);
      }
      return copies.get(m);
    });
    o.material = Array.isArray(o.material) ? next : next[0];
    const col = mats.every(isNeon) && mats.some((m) => m.vertexColors) ? o.geometry?.attributes?.color : null;
    if (!col) return;
    const f = Math.max(...mats.map((m) => Math.max(m.color.r, m.color.g, m.color.b))) || 1;
    for (let i = 0; i < col.count; i++) col.setXYZ(i, r / f, g / f, b / f);
    col.needsUpdate = true;
  });
}

const cache = new Map();
const RIM_KEY = "toyRim2";

function addRim(mat, rimColor, strength, power) {
  mat.userData.rim = { color: new THREE.Color(rimColor), params: new THREE.Vector2(strength, power) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: mat.userData.rim.color };
    shader.uniforms.rimParams = { value: mat.userData.rim.params };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 rimColor;\nuniform vec2 rimParams;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), rimParams.y);
        // silhouettes only: a floor or a roof seen at a low angle gets none (or the ground would glow)
        float rimUp = abs(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));
        totalEmissiveRadiance += rimColor * rimF * rimParams.x * (1.0 - smoothstep(0.5, 0.9, rimUp));`,
      );
  };
  mat.customProgramCacheKey = () => RIM_KEY;
  return mat;
}

/**
 * A toy surface. color may be omitted with vertexColors: true.
 * opts: rough (0.42), metal (0), rim (colour), rimStrength (0.35), rimPower (3), emissive, flat.
 */
export function toy(color = "#ffffff", opts = {}) {
  const key = `toy|${color}|${JSON.stringify(opts)}`;
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: opts.rough ?? 0.42,
    metalness: opts.metal ?? 0,
    vertexColors: Boolean(opts.vertexColors),
    flatShading: Boolean(opts.flat),
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0),
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1,
  });
  m.name = opts.name ?? "Toy";
  addRim(m, opts.rim ?? PAL.white, opts.rimStrength ?? 0.35, opts.rimPower ?? 3); // (a white edge: the brand's, not pink)
  cache.set(key, m);
  return m;
}

/** Adds the rim to any MeshStandardMaterial (for materials that patch their shaders further). */
export const withRim = (mat, rim, strength = 0.35, power = 3) => addRim(mat, rim, strength, power);

/** Re-rims a model's own materials (GLB assets): the family colour on their edges. */
export function rimify(mat, rim = PAL.lime, strength = 0.3) {
  if (!mat?.isMeshStandardMaterial || mat.userData.rim || /MouthInner/.test(mat.name ?? "")) return mat; // a dent's walls stay dark
  return addRim(mat, rim, strength, 3);
}

/** An unlit neon colour, `glow` × brighter than display white so the bloom catches it. */
export function neon(color, glow = 3, opts = {}) {
  const key = `neon|${color}|${glow}|${JSON.stringify(opts)}`;
  if (cache.has(key)) return cache.get(key);
  const c = new THREE.Color(color).multiplyScalar(glow);
  const m = new THREE.MeshBasicMaterial({ color: c, vertexColors: Boolean(opts.vertexColors), transparent: Boolean(opts.transparent), opacity: opts.opacity ?? 1, side: opts.side ?? THREE.FrontSide, depthWrite: opts.depthWrite ?? true, blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: opts.fog ?? true });
  m.name = `Neon_${opts.name ?? color.replace("#", "")}`;
  cache.set(key, m);
  return m;
}

/** Writes a flat colour into a geometry's color attribute (for merging parts into one mesh). */
export function paint(geo, color, mul = 1) {
  const c = new THREE.Color(color).multiplyScalar(mul);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = c.r), (a[i * 3 + 1] = c.g), (a[i * 3 + 2] = c.b);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return geo;
}

/** A material whose `Neon_` name (GLB convention) says it glows: lifts its emissive into HDR for the bloom. */
export function liftNeon(mat) {
  if (!mat || !/^Neon_/i.test(mat.name ?? "")) return;
  if (mat.isMeshStandardMaterial) {
    if (mat.emissive.getHex() === 0) mat.emissive.copy(mat.color);
    mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 3);
  } else if (mat.color) mat.color.multiplyScalar(3);
}
