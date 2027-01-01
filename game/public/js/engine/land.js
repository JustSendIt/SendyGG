// The ground every core game stands on (UNIVERSE.md §4 "The look"): open country, roads and water in engine/cinema.js's
// light, from the photo surfaces in img/arena (SOURCES.md) with everything big drawn by maths, so it's sharp at your
// wheels and still has shape a mile off.
//   land   grass, sand, snow or paving by the recipe; bare earth where it's worn or steep; rock where it's steeper, in
//          ledges and gullies; snow over a line; a wet beach at the water's edge
//   road   asphalt (dry or wet), setts, dirt, sand or packed snow: its lines, its patches and cracks, the rubber laid
//          where cars turn and brake, puddles and ruts
//   water  sea, river, canal or lake: two swells of ripples, shallow to deep, foam where it meets the land
//   tiles  a height field in tiles, fine near what matters and coarse far off, with skirts so no crack shows
// A recipe's colors are its own; a photo gives only its grain (each is divided by its own mean).
import * as THREE from "three";
import { atOnce } from "./breath.js";
import { NEAR, dull, thrown } from "./thrown.js";
import { standalone } from "../vr/see.js";

const loader = new THREE.TextureLoader(), scans = new Map();
/** A photo surface's picture ("c" color, "n" normal), loaded once for the page. */
const coming = [];
/** Every picture asked for so far has come (a place shown before that is grey for a moment). */
export const scansIn = () => Promise.all(coming);
export function scan(id, kind = "c") {
  const k = `${id}_${kind}`;
  if (!scans.has(k)) {
    let t;
    coming.push(new Promise((ok) => (t = loader.load(`/img/arena/${k}.jpg`, ok, undefined, ok)))); // (a missing picture never holds the game)
    (t.wrapS = t.wrapT = THREE.RepeatWrapping), (t.anisotropy = standalone() ? (kind === "c" ? 4 : 2) : 8); // (a headset's own chip pays for each)
    if (kind === "c") t.colorSpace = THREE.SRGBColorSpace;
    scans.set(k, t);
  }
  return scans.get(k);
}
const C = (hex) => ({ value: new THREE.Color(hex) });

/** The dice every ground shader throws: value noise, flat and solid (fit for a vertex shader too). */
export const DICE = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n21(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n31(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);`;
/** The dice above repeat every fifty cells and fall into rows some thousands out: a land kilometers wide swaps them for these. */
export const fairDice = (glsl) => glsl.replace("float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }", "float h21(vec2 p) { vec3 a = fract(p.xyx * vec3(0.1031, 0.103, 0.0973)); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }");
export const NOISE = /* glsl */ `${DICE}
/* a photo's grain (its mean is 1), laid twice at two sizes and turns so it never shows its tile */
vec3 grain(sampler2D s, vec2 p, float k) { vec3 m = max(textureLod(s, p, 12.0).rgb, vec3(0.03)); return mix(texture2D(s, p).rgb, texture2D(s, TURN * p * 0.73 + 0.37).rgb, smoothstep(0.3, 0.7, k)) / m; }
vec2 tilt(sampler2D s, vec2 p, float k) { return mix(texture2D(s, p).xy, texture2D(s, TURN * p * 0.73 + 0.37).xy, smoothstep(0.3, 0.7, k)) * 2.0 - 1.0; }
/* a grain of snow here and there turned just your way (its cells wrapped, or the hash falls into rows far from the middle) */
float spark(vec2 p, vec2 eye) { vec2 c = mod(floor(p), 257.0), f = fract(p) - 0.5; float h = fract(sin(dot(c, vec2(12.9898, 78.233)) + dot(mod(floor(eye * 0.9), 64.0), vec2(3.17, 7.71))) * 43758.5453); return step(0.9965, h) * smoothstep(0.5, 0.1, length(f)); }
/* cracks: how near the border between two cells of a broken sheet (0 on it) */
float crackAt(vec2 p) { vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = vec2(h21(mod(i + g, 211.0)), h21(mod(i + g, 211.0) + 37.0)), d = g + o - f; float l = dot(d, d); if (l < a) (b = a, a = l); else if (l < b) b = l; } return sqrt(b) - sqrt(a); }
/* a height's bump, from how it changes across the screen */
vec3 bumped(vec3 n, vec3 view, float h) {
  vec3 px = dFdx(view), py = dFdy(view), a = cross(py, n), b = cross(n, px); float d = dot(px, a);
  // (n all but lying in the surface, as a model's odd strip can have it: no bump there, or it's noise)
  return normalize(n - sign(d) * (dFdx(h) * a + dFdy(h) * b) * smoothstep(0.08, 0.4, abs(d) / max(length(cross(px, py)), 1e-14)) / max(abs(d), 1e-14));
}`;

export const ROCK = /* glsl */ `
/* rock: warped ridges, four sizes of them, lying in beds */
float rockAt(vec3 p, float px) {
#ifdef ROCKM
  p *= ROCKM; px *= ROCKM;
#endif
  vec3 q = (p + 3.4 * vec3(n31(p * 0.09), n31(p * 0.09 + 9.0), n31(p * 0.09 + 17.0))) * vec3(0.12, 0.2, 0.12);
  float h = 0.0, a = 0.52, w = 0.12 * px;
  for (int i = 0; i < OCT; i++) { float n = 1.0 - abs(2.0 * n31(q) - 1.0); h += a * mix(n * n, 0.36, smoothstep(0.18, 0.5, w)); a *= 0.5; w *= 2.13; q = q * 2.13 + vec3(3.1, 7.7, 1.3); }
  return h;
}
float bedAt(vec3 p) { float y = p.y * uS.w + 1.6 * n21(p.xz * 0.018) + 0.25 * n21(p.xz * 0.21); return 0.6 * n21(vec2(y, 3.0)) + 0.4 * n21(vec2(y * 3.7, 9.0)); }`;

/**
 * Lamps and signs seen again in a wet street: the nearest few of a list, each a soft streak where a look off the ground
 * would meet it (no second drawing of the town). glows() → { uniforms, add([{ x, y, z, w, h, color, k }]), near(eye) }.
 */
export function glows(n = 14, reach = 150) {
  const at = Array.from({ length: n }, () => new THREE.Vector4()), c = Array.from({ length: n }, () => new THREE.Vector4()), L = [];
  return {
    n,
    uniforms: { uGlowAt: { value: at }, uGlowC: { value: c } },
    add: (list) => L.push(...list.map((o) => ({ ...o, c: new THREE.Color(o.color) }))),
    near(ahead) {
      for (const o of L) o.d = Math.hypot(o.x - ahead.x, o.z - ahead.z);
      const near = [...L].sort((a, b) => a.d - b.d).slice(0, n);
      for (let i = 0; i < n; i++) {
        const o = near[i], k = o ? (o.k ?? 1) * Math.max(0, Math.min(1, (reach - o.d) / 40)) : 0;
        if (!o) { c[i].set(0, 0, 0, 1); continue; }
        at[i].set(o.x, o.y, o.z, o.w ?? 1), c[i].set(o.c.r * k, o.c.g * k, o.c.b * k, o.h ?? 1);
      }
    },
  };
}
const GLOWS = /* glsl */ `
#ifdef GLOWN
uniform vec4 uGlowAt[GLOWN]; uniform vec4 uGlowC[GLOWN];
vec3 glowIn(vec3 p, vec2 t, float rough) {
  vec3 V = normalize(p - cameraPosition), R = reflect(V, normalize(vec3(-t.x, 1.0, -t.y))), sum = vec3(0.0); float rr = max(dot(R.xz, R.xz), 1e-4), F = 0.04 + 0.96 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 5.0);
  for (int i = 0; i < GLOWN; i++) {
    vec3 L = uGlowAt[i].xyz - p; float k = max(dot(L.xz, R.xz) / rr, 0.0); vec3 m = R * k - L; float d = length(L);
    float sx = uGlowAt[i].w * 0.5 + d * 0.05 * rough + 0.05, sy = uGlowC[i].w * 0.5 + d * 0.9 * rough + 0.05, a = length(m.xz) / sx, b = m.y / sy;
    sum += uGlowC[i].rgb * exp(-a * a - b * b) * (uGlowC[i].w * 0.5 + 0.05) / sy * step(0.001, k);
  }
  return sum * (F * 1.6 + 0.05);
}
#endif`;

// The open country below as a headset's own chip can take it: the same picture, from three looks at thrown.js's (730 m wide,
// 109 m and 19 m, each turned another way) for some twenty throws of the dice, and one look into a photo for three, only
// where you're near enough to see it, only for what lies there.
const COUNTRY = (dA, dB) => /* glsl */ `
      vec2 q = vG.xz; vec3 Nw = normalize(vNw); float px = max(length(dFdx(vG)), length(dFdy(vG))), steep = 1.0 - Nw.y;
      vec4 wide = texture2D(uNz, q / 730.0), part = texture2D(uNz, TURN * q / 109.0 + 0.31), small = texture2D(uNz, q * TURN / 19.0 + 0.77);
      gNear = smoothstep(0.1, 0.008, px); gH = 0.0; gSlab = 0.0; gFine = small.g;
      float big = wide.r, mid = part.b, k2 = smoothstep(0.28, 0.07, px);
      vec3 leaf = nearBy(uA, q * uS.x, ${dA}, gNear), c = mix(cA1, cA2, smoothstep(0.28, 0.72, big)) * leaf * (0.7 + 0.32 * gFine + 0.28 * mid);
      #ifdef TURF
        float dryness = wide.g * 0.85 + mid * 0.15;
        c = mix(c, c * vec3(1.42, 1.13, 0.66), smoothstep(0.52, 0.74, dryness) * 0.75); c *= mix(vec3(1.0), vec3(0.62, 0.8, 0.66), smoothstep(0.42, 0.24, dryness) * 0.8);
        gTuss = mix(0.5, small.b, k2) + (clamp(leaf.g, 0.4, 1.6) - 1.0) * 0.2;
        c *= 0.62 + 0.76 * smoothstep(0.12, 0.9, gTuss);
      #endif
      #ifdef SLABS
        vec2 sl = q / vec2(uP.z, uP.z * 0.62); sl.x += 0.5 * mod(floor(sl.y), 2.0); vec2 sf = abs(fract(sl) - 0.5), sw = fwidth(sl) + 0.012;
        gSlab = max(smoothstep(0.5 - sw.x, 0.5 - sw.x * 0.3, sf.x), smoothstep(0.5 - sw.y, 0.5 - sw.y * 0.3, sf.y)) * smoothstep(0.35, 0.05, max(fwidth(sl.x), fwidth(sl.y)));
        c *= (0.86 + 0.26 * h21(floor(sl) + 3.0)) * (1.0 - 0.45 * gSlab);
      #endif
      gBare = clamp(uP.x * smoothstep(0.5, 0.78, wide.a * 0.7 + gFine * 0.3) + smoothstep(uL.x * 0.3, uL.x, steep + (gFine - 0.5) * 0.1), 0.0, 1.0);
      gBare = max(gBare, uP.y * (1.0 - smoothstep(0.3, 2.4, vRd + (gFine - 0.5) * 2.2)));
      if (gBare > 0.004) c = mix(c, cB * nearBy(uB, q * uS.y, ${dB}, gNear) * (0.82 + 0.36 * gFine), gBare);
      gRock = smoothstep(uL.x, uL.y, steep + (wide.a - 0.5) * 0.18 + (gFine - 0.5) * 0.08) * (1.0 - step(500.0, vRd));
      if (gRock > 0.01) { // (its ridges, beds and streaks out of the same picture, on its two upright sides)
        #ifdef ROCKM
        vec3 p = vG * ROCKM;
        #else
        vec3 p = vG;
        #endif
        vec2 w = Nw.zx * Nw.zx + 0.001; w /= w.x + w.y; vec3 s1 = p * vec3(0.0044, 0.0073, 0.0044), s2 = p * vec3(0.03, 0.045, 0.03);
        vec4 m1 = texture2D(uNz, s1.xy) * w.x + texture2D(uNz, s1.zy + 0.5) * w.y, m2 = texture2D(uNz, s2.xy + 0.2) * w.x + texture2D(uNz, s2.zy + 0.7) * w.y;
        vec2 rg = 1.0 - abs(2.0 * vec2(m1.b, m1.a) - 1.0); float h = 0.42 * rg.x * rg.x + 0.24 * rg.y * rg.y + 0.3 * (m2.a - 0.36), by = p.y * uS.w + 3.2 * wide.g + 0.25 * mid;
        vec4 beds = texture2D(uNz, vec2(0.13, by / 58.0)); float bed = mix(0.5, 0.6 * beds.a + 0.4 * texture2D(uNz, vec2(0.61, by * 0.0638)).a, smoothstep(6.0, 1.2, px * uS.w * 5.0));
        vec3 r = mix(cR2, cR1, smoothstep(0.12, 0.62, h)) * (0.78 + 0.44 * m2.g);
        r *= mix(1.0, 0.62 + 0.76 * bed, uS.z) * mix(vec3(1.0), mix(vec3(1.12, 0.94, 0.82), vec3(0.92, 1.02, 1.1), bed), uS.z * 0.7);
        r *= 0.82 + 0.3 * texture2D(uNz, vec2(q.x + q.y, vG.y * 0.07) / 58.0).a;
        c = mix(c, r, gRock); gH = (h * 1.9 + bed * uS.z * 1.5) * gRock * smoothstep(3.0, 0.7, px);
      }
      gTop = smoothstep(uL.z, uL.z + 34.0, vG.y + (big - 0.5) * 70.0) * (1.0 - smoothstep(0.34, 0.6, steep + (gFine - 0.5) * 0.2));
      c = mix(c, cT * (0.93 + 0.1 * gFine), gTop);
      float up = vG.y - uL.w + (gFine - 0.5) * 0.7, sand = (1.0 - smoothstep(1.6, 3.6, up)) * (1.0 - gRock);
      if (sand > 0.004) c = mix(c, cS * (0.88 + 0.2 * gFine) * nearBy(uB, q * 0.33, ${dB}, 0.5 * gNear), sand);
      gWet = max(uP.w * smoothstep(0.35, 0.6, part.g * 0.6 + gFine * 0.4), 1.0 - smoothstep(0.15, 0.8, up));
      c *= 1.0 - 0.42 * gWet;
      diffuseColor.rgb = c;`;

/**
 * Open country. R: a [scan, 1/m, color, color] what grows or lies there; b [scan, 1/m, color] the earth under it;
 * rock [lit, shaded] (and rockM: how many times bigger its forms are, for mountains across a bay); beds 0 … 1 (and bedsM: a bed's thickness, m); steep [from, to] (1 − the normal's y) where rock
 * shows; bare 0 … 1 how worn; verge 0 … 1 earth along the road's edge; snow the height (m) it lies above; shore the
 * water's height, with its beach's color; slabs: paving (m) in place of open ground; sheen 0 … 1.
 * lite: worked out shorter, for a headset's own chip (COUNTRY above, and matt: vr/lite.js).
 */
export function landMaterial(R, { low = false, lit = null, lite = false } = {}) {
  const [aId, aK, a1, a2] = R.a, [bId, bK, b1] = R.b, dA = dull(aId), dB = dull(bId), short = lite && Boolean(dA && dB), U = {
    uA: { value: scan(aId) }, uAn: { value: scan(aId, "n") }, uB: { value: scan(bId) }, uBn: { value: scan(bId, "n") },
    cA1: C(a1), cA2: C(a2 ?? a1), cB: C(b1), cR1: C(R.rock?.[0] ?? "#8c8880"), cR2: C(R.rock?.[1] ?? "#57544d"), cT: C(R.snowC ?? "#eef3fa"), cS: C(R.beach ?? "#dcc79a"),
    uS: { value: new THREE.Vector4(aK, bK, R.beds ?? 0.12, 1 / (R.bedsM ?? 5)) },
    uL: { value: new THREE.Vector4(...(R.steep ?? [0.24, 0.42]), R.snow ?? 1e5, R.shore ?? -1e5) },
    uP: { value: new THREE.Vector4(R.bare ?? 0.35, R.verge ?? 1, R.slabs ?? 0, R.wet ?? 0) }, ...(short ? { uNz: { value: thrown() } } : {}),
  };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.94, sheen: low ? 0 : R.sheen ?? 0, sheenRoughness: 0.6, sheenColor: new THREE.Color(a2 ?? a1).lerp(new THREE.Color("#ffffff"), 0.35), envMapIntensity: 0.7 });
  m.name = "Land";
  const turf = R.turf ?? /^Grass/.test(R.a[0]);
  m.defines = { ...m.defines, OCT: low ? 2 : 4, ...(R.slabs ? { SLABS: "" } : {}), ...(turf ? { TURF: "" } : {}), ...(low ? { LOWFI: "" } : {}), ...(lit ? { GLOWN: lit.n } : {}), ...(R.rockM ? { ROCKM: (1 / R.rockM).toFixed(4) } : {}), ...(short ? { MATT: "" } : {}) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, lit?.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aRd; varying float vRd; varying vec3 vG, vNw;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRd = aRd; vG = (modelMatrix * vec4(position, 1.0)).xyz; vNw = normalize(mat3(modelMatrix) * normal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      varying float vRd; varying vec3 vG, vNw; uniform sampler2D uA, uAn, uB, uBn; uniform vec3 cA1, cA2, cB, cR1, cR2, cT, cS; uniform vec4 uS, uL, uP;
      float gNear, gBare, gRock, gTop, gWet, gFine, gH, gSlab, gTuss = 0.5;\n${NOISE}\n${ROCK}\n${GLOWS}${short ? `\nuniform sampler2D uNz;${NEAR}` : ""}`)
      .replace("#include <color_fragment>", short ? COUNTRY(dA, dB) : `
      vec2 q = vG.xz; vec3 Nw = normalize(vNw); float px = max(length(dFdx(vG)), length(dFdy(vG))), steep = 1.0 - Nw.y;
      gNear = smoothstep(0.1, 0.008, px); gH = 0.0; gSlab = 0.0;
      float big = n21(q * 0.011) * 0.5 + n21(q * 0.043 + 7.0) * 0.3 + n21(q * 0.19 + 3.0) * 0.2, k1 = smoothstep(0.9, 0.25, px), k2 = smoothstep(0.28, 0.07, px); // (each size of detail goes before it would shimmer)
      gFine = 0.5 + (n21(q * 1.1 + 5.0) - 0.5) * 0.6 * k1 + (n21(q * 3.7) - 0.5) * 0.4 * k2; float mid = n21(q * 0.33 + 13.0) * 0.6 + n21(TURN * q * 0.71) * 0.4;
      // what lies on top, and the earth under it where it's worn, steep, or cut by the road
      vec3 c = mix(cA1, cA2, smoothstep(0.28, 0.72, big)) * mix(vec3(1.0), grain(uA, q * uS.x, gFine), mix(0.45, 1.0, gNear)) * (0.7 + 0.32 * gFine + 0.28 * mix(0.5, mid, smoothstep(2.4, 0.6, px)));
      #ifdef TURF
        // a meadow: straw where it's dry, deep green where it's lush, and the tussocks that throw the light about
        float dryness = n21(q * 0.027 + 41.0) * 0.55 + n21(TURN * q * 0.13 + 4.0) * 0.3 + mid * 0.15, k3 = smoothstep(0.09, 0.02, px);
        c = mix(c, c * vec3(1.42, 1.13, 0.66), smoothstep(0.52, 0.74, dryness) * 0.75); c *= mix(vec3(1.0), vec3(0.62, 0.8, 0.66), smoothstep(0.42, 0.24, dryness) * 0.8);
        float tuss = n21(q * 1.9 + 31.0) * 0.55 + n21(TURN * q * 4.3 + 2.0) * 0.45; gTuss = mix(0.5, tuss, k2) + (n21(q * vec2(17.0, 11.0)) - 0.5) * 0.36 * k3;
        c *= 0.62 + 0.76 * smoothstep(0.12, 0.9, gTuss);
      #endif
      #ifdef SLABS
        vec2 sl = q / vec2(uP.z, uP.z * 0.62); sl.x += 0.5 * mod(floor(sl.y), 2.0); vec2 sf = abs(fract(sl) - 0.5), sw = fwidth(sl) + 0.012;
        gSlab = max(smoothstep(0.5 - sw.x, 0.5 - sw.x * 0.3, sf.x), smoothstep(0.5 - sw.y, 0.5 - sw.y * 0.3, sf.y)) * smoothstep(0.35, 0.05, max(fwidth(sl.x), fwidth(sl.y)));
        c *= (0.86 + 0.26 * h21(floor(sl) + 3.0)) * (1.0 - 0.45 * gSlab);
      #endif
      gBare = clamp(uP.x * smoothstep(0.5, 0.78, n21(q * 0.05 + 21.0) * 0.7 + gFine * 0.3) + smoothstep(uL.x * 0.3, uL.x, steep + (gFine - 0.5) * 0.1), 0.0, 1.0);
      gBare = max(gBare, uP.y * (1.0 - smoothstep(0.3, 2.4, vRd + (gFine - 0.5) * 2.2)));
      c = mix(c, cB * mix(vec3(1.0), grain(uB, q * uS.y, gFine), mix(0.45, 1.0, gNear)) * (0.82 + 0.36 * gFine), gBare);
      gRock = smoothstep(uL.x, uL.y, steep + (n21(q * 0.08 + 2.0) - 0.5) * 0.18 + (gFine - 0.5) * 0.08) * (1.0 - step(500.0, vRd)); // (aRd 999: heaped by hand or by the wind, never a cliff)
      if (gRock > 0.01) {
        float h = rockAt(vG, px), bed = mix(0.5, bedAt(vG), smoothstep(6.0, 1.2, px * uS.w * 5.0));
        vec3 r = mix(cR2, cR1, smoothstep(0.12, 0.62, h)) * (1.0 + 0.44 * (n31(vG * 0.7) - 0.5) * k1);
        r *= mix(1.0, 0.62 + 0.76 * bed, uS.z) * mix(vec3(1.0), mix(vec3(1.12, 0.94, 0.82), vec3(0.92, 1.02, 1.1), bed), uS.z * 0.7);
        r *= 0.82 + 0.3 * n21(vec2(dot(q, vec2(0.7, 0.7)) * 1.4, vG.y * 0.07)); // (water's streaks down the face)
        c = mix(c, r, gRock); gH = (h * 1.9 + bed * uS.z * 1.5) * gRock * smoothstep(3.0, 0.7, px);
      }
      gTop = smoothstep(uL.z, uL.z + 34.0, vG.y + (big - 0.5) * 70.0) * (1.0 - smoothstep(0.34, 0.6, steep + (gFine - 0.5) * 0.2));
      c = mix(c, cT * (0.93 + 0.1 * gFine), gTop);
      // the water's edge: a beach, dark where it's wet
      float up = vG.y - uL.w + (gFine - 0.5) * 0.7, sand = 1.0 - smoothstep(1.6, 3.6, up);
      c = mix(c, cS * (0.88 + 0.2 * gFine) * mix(vec3(1.0), grain(uB, q * 0.33, gFine), 0.5 * gNear), sand * (1.0 - gRock));
      gWet = max(uP.w * smoothstep(0.35, 0.6, n21(q * 0.31 + 11.0) * 0.6 + gFine * 0.4), 1.0 - smoothstep(0.15, 0.8, up));
      c *= 1.0 - 0.42 * gWet;
      diffuseColor.rgb = c;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.72, max(gTop, gRock * 0.35)), 0.16, gWet * (1.0 - gRock * 0.5));")
      .replace("#include <normal_fragment_maps>", short ? `{
        float k = gNear * (1.0 - gRock) * (1.0 - 0.7 * gTop) * (1.0 - 0.75 * gWet);
        if (k > 0.02) { vec2 t = (texture2D(uAn, vG.xz * uS.x).xy * 2.0 - 1.0) * k; normal = normalize(normal + (viewMatrix * vec4(-t.x * 0.8, 0.0, t.y * 0.8, 0.0)).xyz); }
      }` : `{
        vec2 t = mix(tilt(uAn, vG.xz * uS.x, gFine), tilt(uBn, vG.xz * uS.y, gFine), gBare) * gNear * (1.0 - gRock) * (1.0 - 0.7 * gTop) * (1.0 - 0.75 * gWet);
        normal = normalize(normal + (viewMatrix * vec4(-t.x * 0.8, 0.0, t.y * 0.8, 0.0)).xyz);
        #ifndef LOWFI
        normal = bumped(normal, -vViewPosition, gH * (1.0 - gTop * 0.7) - 0.012 * gSlab + 0.05 * gFine * gTop + 0.11 * (gTuss - 0.5) * (1.0 - gBare) * (1.0 - gRock));
        #endif
      }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      // (snow's glitter: a grain here and there turned just your way)
      totalEmissiveRadiance += gTop * gNear * spark(vG.xz * 55.0, cameraPosition.xz) * vec3(0.55, 0.6, 0.7);
      #ifdef GLOWN
      totalEmissiveRadiance += glowIn(vG, vec2(n21(vG.xz * 3.0) - 0.5, n21(vG.xz * 3.0 + 9.0) - 0.5) * 0.05, mix(0.3, 0.05, gWet)) * (0.35 + gWet);
      #endif`);
  };
  m.customProgramCacheKey = () => `land3${low}${Boolean(R.slabs)}${turf}${lit?.n ?? 0}${R.rockM ?? ""}${short ? `lite${aId}${bId}` : ""}`;
  return m;
}

/** What a road is made of: its colors, grain, whether it has painted lines, how it shines, ruts (0 … 1). */
export const ROADS = {
  asphalt: { scan: "Asphalt031", k: 0.42, c: ["#4b4b4b", "#5e5d5b"], lines: 1, rough: 0.86 },
  wet: { scan: "Asphalt031", k: 0.42, c: ["#24262c", "#31343b"], lines: 1, rough: 0.34, wet: 1 },
  cobbles: { scan: "PavingStones150", k: 0.34, c: ["#8b8174", "#9d9283"], lines: 0, rough: 0.72, n: 1.5 },
  sand: { scan: "Ground093C", k: 0.3, c: ["#d3ab6e", "#e2bf85"], lines: 0, rough: 0.96, ruts: 0.8 },
  dirt: { scan: "Ground054", k: 0.4, c: ["#80502f", "#9a6540"], lines: 0, rough: 0.95, ruts: 1, puddles: 0.8 },
  redDirt: { scan: "Ground054", k: 0.4, c: ["#a4552f", "#bd6c40"], lines: 0, rough: 0.95, ruts: 1 },
  snow: { scan: "Snow014", k: 0.28, c: ["#dbe4f0", "#f1f5fb"], lines: 0, rough: 0.55, ruts: 0.75, ice: 1 },
};
/**
 * A road (its mesh: `aWay` = [m across from the middle, m along], `aWear` = [where the racing line runs (m across), how
 * hard cars turn or brake there 0 … 1]). half: m from its middle to the barrier; len: its length; start: a chequered line
 * at 0.
 */
export function roadMaterial(kind, { half, len, low = false, start = true, lit = null } = {}) {
  const S = ROADS[kind] ?? ROADS.asphalt, U = { uA: { value: scan(S.scan) }, uAn: { value: scan(S.scan, "n") }, c1: C(S.c[0]), c2: C(S.c[1]), uR: { value: new THREE.Vector4(half, S.k, S.ruts ?? 0, S.wet ?? S.puddles ?? 0) }, uLen: { value: len }, uT: { value: 0 } };
  const m = new THREE.MeshStandardMaterial({ roughness: S.rough, polygonOffset: true, polygonOffsetFactor: -1 });
  m.name = "Road";
  m.userData.U = U;
  m.defines = { ...(S.lines ? { LINES: "" } : {}), ...(S.ruts ? { RUTS: "" } : {}), ...(S.wet ? { WET: "" } : {}), ...(S.ice ? { ICE: "" } : {}), ...(low ? { LOWFI: "" } : {}), ...(start ? { START: "" } : {}), ...(lit ? { GLOWN: lit.n } : {}), GRIT: (S.n ?? 0.9).toFixed(2) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, lit?.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aWay, aWear; varying vec2 vWay, vWear; varying vec3 vG;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWay = aWay; vWear = aWear; vG = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      varying vec2 vWay, vWear; varying vec3 vG; uniform sampler2D uA, uAn; uniform vec3 c1, c2; uniform vec4 uR; uniform float uLen, uT;
      float rNear, rPaint, rPool, rRub, rH; vec2 rTilt = vec2(0.0);\n${NOISE}\n${GLOWS}
      float inside(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }`)
      .replace("#include <color_fragment>", `
      vec2 q = vG.xz; float x = vWay.x, s = vWay.y, px = max(length(dFdx(vG)), length(dFdy(vG))), wx = fwidth(x) * 0.7 + 0.004, ws = fwidth(s) * 0.7 + 0.004;
      rNear = smoothstep(0.09, 0.006, px); rPaint = 0.0; rPool = 0.0; rH = 0.0;
      float fine = n21(q * 2.3) * 0.5 + n21(q * 7.1 + 3.0) * 0.5, big = n21(q * 0.07 + 5.0) * 0.6 + n21(vec2(x * 0.5, s * 0.035)) * 0.4;
      vec3 c = mix(c1, c2, big) * mix(vec3(1.0), grain(uA, q * uR.y, n21(q * 0.4)), mix(0.35, 0.95, rNear));
      // where the cars run: rubber laid dark and smooth on a hard road, tracks pressed into a soft one
      float dl = x - vWear.x, lane = exp(-dl * dl * 0.09), tire = exp(-pow(abs(dl) - 0.82, 2.0) * 9.0) * (0.65 + 0.35 * n21(vec2(x * 3.0, s * 0.06)));
      rRub = clamp(lane * (0.22 + 0.5 * vWear.y) + tire * vWear.y * 0.7, 0.0, 1.0);
      #ifdef RUTS
        float wob = (n21(vec2(s * 0.05, 1.0)) - 0.5) * 1.6, r1 = exp(-pow(abs(x - vWear.x * 0.6 - wob) - 0.85, 2.0) * 5.0), r2 = exp(-pow(abs(x + 2.6 + wob) - 0.8, 2.0) * 6.0) * 0.6, rut = max(r1, r2) * uR.z;
        float crown = n21(vec2(x * 1.7, s * 0.3)) * 0.5 + fine * 0.5;
        rH = -0.10 * rut + 0.05 * crown + 0.012 * rut * sin(s * 21.0) * rNear;
        #ifdef ICE
          c = mix(c, vec3(0.42, 0.55, 0.68), rut * 0.55); c *= 0.92 + 0.12 * crown;
        #else
          c *= mix(1.0, 0.66, rut) * (0.86 + 0.28 * crown); c = mix(c, c * 0.72, smoothstep(0.62, 0.9, n21(q * 0.9 + 4.0)) * 0.5);
        #endif
      #else
        c *= mix(1.0, 0.52, rRub * 0.8);
      #endif
      #ifdef LINES
        // patched and mended: squares of newer tar, sealed joints, cracks wandering along
        vec2 pc = vec2(floor((x + 40.0) / 3.4), floor(s / 9.0)); float pr = h21(pc), patch_ = step(0.93, pr) * inside(fract((x + 40.0) / 3.4), 0.06, 0.94, 0.012) * inside(fract(s / 9.0), 0.1, 0.35 + 0.5 * h21(pc + 7.0), 0.01);
        c *= 1.0 - 0.2 * patch_;
        float cr = abs(fract(x * 0.17 + 0.5 * n21(vec2(s * 0.09, 3.0)) + 0.13 * n21(vec2(s * 0.9, x * 0.8)) + 0.05 * n21(vec2(s * 4.1, 7.0))) - 0.5), crack = smoothstep(0.0035 + px * 0.16, 0.0008, cr) * smoothstep(0.62, 0.8, n21(vec2(floor(x * 0.17) + 9.0, s * 0.031))) * smoothstep(0.08, 0.02, px);
        c *= 1.0 - 0.45 * crack; rH -= 0.01 * crack;
        // the lines, worn where they're driven over
        float worn = 0.8 - 0.55 * smoothstep(0.55, 0.8, fine * 0.6 + n21(q * 0.8) * 0.4) - 0.25 * rRub;
        rPaint = inside(abs(x), uR.x - 0.78, uR.x - 0.6, wx) + inside(x, -0.07, 0.07, wx) * inside(mod(s, 9.0), 1.0, 4.0, ws);
        rPaint *= worn; c = mix(c, vec3(0.82, 0.83, 0.8), rPaint);
      #endif
      #ifdef START
        float s0 = s > uLen * 0.5 ? s - uLen : s, on = inside(s0, -0.9, 0.9, ws) * inside(abs(x), 0.0, uR.x - 0.6, wx);
        vec2 k = vec2(x, s0 + 0.9) / 0.6, kw = fwidth(k) * 0.8 + 0.01, tri = 2.0 * (abs(fract((k - 0.5 * kw) * 0.5) - 0.5) - abs(fract((k + 0.5 * kw) * 0.5) - 0.5)) / kw;
        c = mix(c, mix(vec3(0.035), vec3(0.85), 0.5 - 0.5 * tri.x * tri.y) * (0.88 + 0.2 * fine), on * 0.94); rPaint = max(rPaint, on * 0.8);
      #endif
      // grit and dust swept to the edges
      float edge = smoothstep(uR.x - 1.9, uR.x + 0.4, abs(x) + (fine - 0.5) * 1.2);
      c = mix(c, c * 0.7 + vec3(0.055, 0.05, 0.042), edge * 0.5);
      #ifdef WET
        rPool = smoothstep(0.5, 0.62, n21(q * 0.16 + 3.0) * 0.55 + n21(q * 0.5) * 0.25 + edge * 0.22 + 0.06); c *= mix(1.0, 0.45, rPool);
      #elif !defined(LINES)
        rPool = smoothstep(0.66, 0.74, n21(q * 0.13 + 3.0) * 0.6 + fine * 0.12 + 0.2 * clamp(-rH * 9.0, 0.0, 1.0)) * step(0.01, uR.w); c *= mix(1.0, 0.5, rPool);
      #endif
      diffuseColor.rgb = c;`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor * (0.92 + 0.16 * n21(vG.xz * 5.0)), roughnessFactor * 0.72, rRub * 0.7);
      roughnessFactor = mix(mix(roughnessFactor, 0.6, rPaint * 0.6), 0.03, rPool);
      #ifdef ICE
      roughnessFactor = mix(roughnessFactor, 0.2, clamp(-rH * 9.0, 0.0, 1.0));
      #endif
      roughnessFactor = max(0.16, roughnessFactor); // (a mirror throws the sun itself back, blinding)`)
      .replace("#include <normal_fragment_maps>", `{
        vec2 t = tilt(uAn, vG.xz * uR.y, n21(vG.xz * 0.4)) * rNear * GRIT * (1.0 - 0.95 * rPool) * (1.0 - 0.5 * rPaint);
        #ifdef WET
          // rain's rings on the standing water
          vec2 rc = floor(vG.xz * 2.2), rf = fract(vG.xz * 2.2) - 0.5; float rt = fract(uT * 0.9 + h21(rc)), rr = length(rf + 0.3 * (vec2(h21(rc + 3.0), h21(rc + 8.0)) - 0.5));
          t += normalize(rf + 0.001) * sin((rr - rt * 0.5) * 60.0) * smoothstep(0.09, 0.0, abs(rr - rt * 0.5)) * (1.0 - rt) * rNear * (0.25 + 0.5 * rPool);
        #endif
        rTilt = t; normal = normalize(normal + (viewMatrix * vec4(-t.x, 0.0, t.y, 0.0)).xyz * 0.7);
        #ifndef LOWFI
        normal = bumped(normal, -vViewPosition, rH * (1.0 - rPool));
        #endif
      }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      #ifdef ICE
      totalEmissiveRadiance += rNear * spark(vG.xz * 55.0, cameraPosition.xz) * vec3(0.5, 0.55, 0.65);
      #endif
      #ifdef GLOWN
      totalEmissiveRadiance += glowIn(vG, rTilt * 0.1, mix(0.24, 0.03, rPool)) * (1.0 - 0.5 * rRub);
      #endif`);
  };
  m.customProgramCacheKey = () => `road1${kind}${low}${start}${lit?.n ?? 0}`;
  return m;
}

/**
 * Water: c [shallow, deep]; depth: { tex, box } the land's height (m) as a picture over [x0, z0, w, d] (for its shallows and
 * its foam), or none; level: its height; wave: how big its ripples are; flow [x, z] m/s.
 */
export function waterMaterial({ c = ["#3f9aa6", "#0d3f5c"], depth = null, level = 0, wave = 1, flow = [0.35, 0.22], foam = 1, opacity = 1 } = {}) {
  const U = { cS: C(c[0]), cD: C(c[1]), uT: { value: 0 }, uW: { value: new THREE.Vector4(wave, flow[0], flow[1], foam) }, uLev: { value: level }, tH: { value: depth?.tex ?? null }, uBox: { value: new THREE.Vector4(...(depth?.box ?? [0, 0, 1, 1])) } };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.07, metalness: 0, ior: 1.33, specularIntensity: 1, envMapIntensity: 1.1, transparent: opacity < 1, opacity });
  m.name = "Water";
  m.userData.U = U;
  if (depth) m.defines = { ...m.defines, DEPTH: "" };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      varying vec3 vG; uniform vec3 cS, cD; uniform float uT, uLev; uniform vec4 uW, uBox; uniform sampler2D tH; float wFoam, wFar; vec2 wTilt;\n${NOISE}
      float swell(vec2 p) { return n21(p) * 0.5 + n21(TURN * p * 2.1 + uT * 0.35) * 0.3 + n21(p * 4.7 - uT * 0.5) * 0.2; }`)
      .replace("#include <color_fragment>", `
      vec2 q = vG.xz, fl = uW.yz * uT; float dist = length(cameraPosition - vG);
      wFar = smoothstep(40.0, 700.0, dist);
      // two swells crossing, and the chop on them (its slope, by differences)
      float e = 0.12 + dist * 0.002; vec2 a = q * 0.32 + fl, b = TURN * q * 0.09 - fl * 0.4;
      float h0 = swell(a) + 2.2 * swell(b), hx = swell(a + vec2(e, 0.0) * 0.32) + 2.2 * swell(b + TURN * vec2(e, 0.0) * 0.09), hz = swell(a + vec2(0.0, e) * 0.32) + 2.2 * swell(b + TURN * vec2(0.0, e) * 0.09);
      wTilt = vec2(hx - h0, hz - h0) / e * uW.x * mix(1.0, 0.35, wFar);
      float deep = 1.0; wFoam = 0.0;
      #ifdef DEPTH
        vec2 uv = (q - uBox.xy) / uBox.zw; float bed = uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 ? uLev - texture2D(tH, uv).r : 30.0;
        deep = 1.0 - exp(-max(bed, 0.0) * 0.32);
        float lap = sin(bed * 2.4 + uT * 1.1 + n21(q * 0.12) * 6.0), line = smoothstep(2.6, 0.0, bed) * smoothstep(0.2, 0.95, lap * 0.5 + 0.5) + smoothstep(0.6, 0.0, bed);
        wFoam = clamp(line, 0.0, 1.0) * smoothstep(0.36, 0.62, n21(q * 1.7 + fl) * 0.55 + n21(q * 5.3 - fl * 2.0) * 0.45);
      #endif
      wFoam = max(wFoam, smoothstep(0.83, 0.93, h0 / 3.2 + 0.12 * n21(q * 3.0)) * 0.6 * (1.0 - wFar)) * uW.w;
      vec3 c = mix(cS, cD, deep) * (0.9 + 0.2 * n21(q * 0.02));
      diffuseColor.rgb = mix(c, vec3(0.9, 0.95, 0.97), wFoam);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.2, wFar), 0.75, wFoam);")
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + (viewMatrix * vec4(-wTilt.x, 0.0, -wTilt.y, 0.0)).xyz * (1.0 - 0.6 * wFoam));");
  };
  m.customProgramCacheKey = () => `water1${Boolean(depth)}`;
  return m;
}

/**
 * A height field in tiles. heightAt(x, z) its height; nearAt(x, z) how far (m) from what matters (a road's edge): tiles
 * near it are fine, far ones coarse. Every `span` tiles are one mesh (so what's behind you isn't drawn).
 * Returns { group, heightAt } (heightAt: the drawn surface's own height, as cheap as a lookup), a tile at a time (breath.js).
 */
export function* tiledLand({ x0, z0, size, heightAt, nearAt, material, tile = 48, span = 5, cells = [24, 12, 6], reach = [22, 110], skirt = 1.6 }) {
  const n = Math.ceil(size / tile), T = new Array(n * n), group = new THREE.Group();
  group.name = "land";
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const tx = x0 + i * tile, tz = z0 + j * tile;
      let d = Infinity;
      for (const [a, b] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0, 0.5], [1, 0.5], [0.5, 1]]) d = Math.min(d, nearAt(tx + a * tile, tz + b * tile));
      const c = d < reach[0] ? cells[0] : d < reach[1] ? cells[1] : cells[2], w = c + 3, st = tile / c, H = new Float32Array(w * w);
      for (let b = 0; b < w; b++) for (let a = 0; a < w; a++) H[b * w + a] = heightAt(tx + (a - 1) * st, tz + (b - 1) * st);
      T[j * n + i] = { tx, tz, c, w, st, H };
      yield;
    }
  for (let J = 0; J < n; J += span)
    for (let I = 0; I < n; I += span) {
      const pos = [], nor = [], rd = [], idx = [];
      for (let j = J; j < Math.min(n, J + span); j++)
        for (let i = I; i < Math.min(n, I + span); i++) {
          const { tx, tz, c, w, st, H } = T[j * n + i], base = pos.length / 3;
          const at = (a, b, drop) => {
            const k = (b + 1) * w + a + 1, dx = (H[k + 1] - H[k - 1]) / (2 * st), dz = (H[k + w] - H[k - w]) / (2 * st), l = Math.hypot(dx, 1, dz), x = tx + a * st, z = tz + b * st;
            pos.push(x, H[k] - drop, z), nor.push(-dx / l, 1 / l, -dz / l), rd.push(c === cells[2] ? 99 : nearAt(x, z));
          };
          for (let b = 0; b <= c; b++) for (let a = 0; a <= c; a++) at(a, b, 0);
          for (let b = 0; b < c; b++)
            for (let a = 0; a < c; a++) {
              const k = base + b * (c + 1) + a;
              idx.push(k, k + c + 1, k + 1, k + 1, k + c + 1, k + c + 2);
            }
          // the skirt: each side's edge again, let down
          for (const [f, g] of [[(k) => [k, 0], 1], [(k) => [k, c], 0], [(k) => [0, k], 0], [(k) => [c, k], 1]]) {
            const s = pos.length / 3;
            for (let k = 0; k <= c; k++) at(...f(k), skirt);
            for (let k = 0; k < c; k++) {
              const [a, b] = f(k), [a2, b2] = f(k + 1), p = base + b * (c + 1) + a, q = base + b2 * (c + 1) + a2;
              g ? idx.push(p, q, s + k, q, s + k + 1, s + k) : idx.push(p, s + k, q, q, s + k, s + k + 1);
            }
          }
          yield;
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)), g.setAttribute("aRd", new THREE.Float32BufferAttribute(rd, 1));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, material);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      group.add(m);
    }
  return {
    group,
    heightAt(x, z) {
      const i = Math.max(0, Math.min(n - 1, Math.floor((x - x0) / tile))), j = Math.max(0, Math.min(n - 1, Math.floor((z - z0) / tile))), t = T[j * n + i];
      const fx = Math.max(0, Math.min(t.c - 1e-6, (x - t.tx) / t.st)), fz = Math.max(0, Math.min(t.c - 1e-6, (z - t.tz) / t.st)), a = Math.floor(fx), b = Math.floor(fz), u = fx - a, v = fz - b, k = (b + 1) * t.w + a + 1, H = t.H;
      // (the two triangles each cell is drawn as)
      return u + v <= 1 ? H[k] + (H[k + 1] - H[k]) * u + (H[k + t.w] - H[k]) * v : H[k + t.w + 1] + (H[k + t.w] - H[k + t.w + 1]) * (1 - u) + (H[k + 1] - H[k + t.w + 1]) * (1 - v);
    },
  };
}

/** The country beyond: rings from r0 to r1 round (cx, cz), closer together near you. heightAt(x, z, u) (u 0 … 1 outward). */
export const farLand = (o) => atOnce(farSteps(o));
/** It, a ring at a time. */
export function* farSteps({ cx, cz, r0, r1, heightAt, material, around = 300, rings = 34 }) {
  const pos = [], rd = [], idx = [];
  for (let j = 0; j <= rings; j++, yield)
    for (let i = 0; i <= around; i++) {
      const u = j / rings, r = r0 * (r1 / r0) ** u, a = ((i % around) / around) * Math.PI * 2, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      pos.push(x, heightAt(x, z, u), z), rd.push(99);
      if (j < rings && i < around) {
        const k = j * (around + 1) + i;
        idx.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("aRd", new THREE.Float32BufferAttribute(rd, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // (the seam's two edges face the same way)
  const N = g.attributes.normal;
  for (let j = 0; j <= rings; j++) {
    const a = j * (around + 1), b = a + around, v = new THREE.Vector3().fromBufferAttribute(N, a).add(new THREE.Vector3().fromBufferAttribute(N, b)).normalize();
    N.setXYZ(a, v.x, v.y, v.z), N.setXYZ(b, v.x, v.y, v.z);
  }
  const m = new THREE.Mesh(g, material);
  m.name = "far-land";
  m.matrixAutoUpdate = false;
  return m;
}
