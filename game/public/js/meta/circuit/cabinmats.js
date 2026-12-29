// What a cockpit is made of (cockpit.js): one lit material for everything you could touch in it (leather, suede, carbon,
// brushed metal, wood, rubber … each corner says which, so a whole cabin is one draw), its glass, and its gauges.
// The sun comes in only through the windows: a point is lit when the line from it to the sun leaves by the glass, worked out
// from the cabin's own roof, doors and dash, so a sharp patch of sun crosses the dash and your hands as you turn (and no
// shadow map has to know about a car's inside).
//   each corner: color; aSkin (roughness, metal, how much of the sky it sees, which skin); aUv (its place on it, m)
import * as THREE from "three";
import { mulberry } from "../../helpers.js";

/** The skins, by the number a corner carries. */
export const SKIN = { plain: 0, leather: 1, suede: 2, carbon: 3, brushed: 4, perforated: 5, grain: 6, quilt: 7, cloth: 8, wood: 9, ribs: 10, knurl: 11, glow: 20 };

/** What every cockpit shader reads: there's one cockpit at a time (yours). */
export const CAB = {
  uCab: { value: new THREE.Matrix4() }, // the world → the cabin
  uRoof: { value: new THREE.Vector4(0.5, 1.1, 0, 0.7) }, // half its width, its height, its back and front (z); w ≤ z: none
  uSide: { value: new THREE.Vector4(0.7, 0.85, 1.3, 0.8) }, // the doors' x and their tops; the windshield's foot (z, y)
  uNight: { value: 0 },
  uGlowP: { value: new THREE.Vector3(0.35, 0.7, 1) }, // the gauges' own light on what's round them, at night
  uGlowC: { value: new THREE.Color("#9fe0ff") },
  uSkins: { value: null },
};

/** The skins' relief, 256 × 256, repeating: r leather's creases, g a 2 × 2 twill, b brushed lines, a fine fibers. */
function skinsTexture() {
  const N = 256, data = new Uint8Array(N * N * 4), rnd = mulberry(7), G = 26, px = [], put = (i, k, v) => (data[i * 4 + k] = Math.max(0, Math.min(255, Math.round(v * 255))));
  for (let i = 0; i < G * G; i++) px.push([rnd() * 0.9 + 0.05, rnd() * 0.9 + 0.05]);
  const line = Float32Array.from({ length: N }, () => rnd()), fiber = Float32Array.from({ length: N * N }, () => rnd());
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x / N) * G, v = (y / N) * G, cu = Math.floor(u), cv = Math.floor(v);
    let a = 9, b = 9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const p = px[((cv + dy + G) % G) * G + ((cu + dx + G) % G)], d = Math.hypot(cu + dx + p[0] - u, cv + dy + p[1] - v);
      d < a ? ((b = a), (a = d)) : d < b && (b = d);
    }
    put(i, 0, Math.min(1, (b - a) * 2.6) * (1 - a * 0.25));
    // (twill: each tow over two and under two, a step on each row)
    const T = 32, tx = Math.floor(x / T), ty = Math.floor(y / T), over = (((tx + ty) % 4) + 4) % 4 < 2, fx = (x % T) / T - 0.5, fy = (y % T) / T - 0.5, w = over ? fx : fy;
    put(i, 1, (over ? 0.78 : 0.3) + (0.22 - w * w * 1.2));
    let s = 0;
    for (let k = -3; k <= 3; k++) s += line[(y + k + N) % N] * (4 - Math.abs(k));
    put(i, 2, 0.5 + (s / 16 - 0.5) * 1.1 + (line[y] - 0.5) * 0.35 + (fiber[y * N + (x >> 4)] - 0.5) * 0.12);
    const f = (dx, dy) => fiber[((y + dy + N) % N) * N + ((x + dx + N) % N)];
    put(i, 3, f(0, 0) * 0.4 + (f(1, 0) + f(0, 1) + f(-1, 0) + f(0, -1)) * 0.15);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  (t.wrapS = t.wrapT = THREE.RepeatWrapping), (t.magFilter = THREE.LinearFilter), (t.minFilter = THREE.LinearMipmapLinearFilter), (t.generateMipmaps = true), (t.anisotropy = 4), (t.needsUpdate = true);
  return t;
}

const SUN = /* glsl */ `
uniform vec4 uRoof, uSide; uniform float uNight; uniform vec3 uGlowP, uGlowC; varying vec3 vCab;
// how much of the sun reaches p (in the cabin), d toward it: over the doors, over the dash, past the roof
float cabinSun(vec3 p, vec3 d) {
  if (d.y < 0.02) return 0.0;
  float k = 1.0, e = 0.034, t = (uRoof.y - p.y) / d.y;
  vec3 q = p + d * t;
  if (uRoof.w > uRoof.z) k *= 1.0 - smoothstep(uRoof.z - e, uRoof.z + e, q.z) * (1.0 - smoothstep(uRoof.w - e, uRoof.w + e, q.z)) * (1.0 - smoothstep(uRoof.x - e, uRoof.x + e, abs(q.x)));
  float side = d.x > 0.0 ? uSide.x : -uSide.x, y = p.y + d.y * max(0.0, (side - p.x) / (abs(d.x) < 1e-3 ? 1e-3 * sign(side) : d.x));
  k *= smoothstep(uSide.y - e, uSide.y + e, y);
  if (d.z > 1e-3) k *= smoothstep(uSide.w - e, uSide.w + e, p.y + d.y * max(0.0, (uSide.z - p.z) / d.z));
  return k;
}`;

let cabin = null;
/** The one material of everything solid in a cockpit. */
export function cabinMat() {
  if (cabin) return cabin;
  CAB.uSkins.value ??= skinsTexture();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  m.name = "Cabin";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, CAB);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aSkin; attribute vec2 aUv; varying vec4 vSkin; varying vec2 vUvC; varying vec3 vCab; uniform mat4 uCab;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSkin = aSkin; vUvC = aUv; vCab = (uCab * (modelMatrix * vec4(position, 1.0))).xyz;")
      // (the world's own shadows, a tunnel's or a tree's, as they fall over its roof: never the car's on itself)
      .replace("#include <shadowmap_vertex>", "#ifdef USE_SHADOWMAP\nworldPosition.y += 2.4;\n#endif\n#include <shadowmap_vertex>");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec4 vSkin; varying vec2 vUvC; uniform sampler2D uSkins;${SUN}
float cabTile(int k) { return k == 1 || k == 5 ? 26.0 : k == 6 ? 48.0 : k == 2 ? 30.0 : k == 3 ? 28.0 : k == 8 ? 60.0 : k == 7 ? 26.0 : 6.0; }
float cabH(vec2 u, int k) {
  if (k == 3 || k == 8) return texture2D(uSkins, u * cabTile(k)).g;
  if (k == 2) return texture2D(uSkins, u * 30.0).a;
  if (k == 4) return texture2D(uSkins, u * vec2(1.5, 9.0)).b;
  if (k == 9) return texture2D(uSkins, u * vec2(0.5, 2.6) + 0.02 * sin(u.yx * 30.0)).b;
  if (k == 10) return smoothstep(-0.6, 0.6, sin(u.y * 700.0));
  if (k == 11) return 0.5 + 0.25 * (sin((u.x + u.y) * 1900.0) + sin((u.x - u.y) * 1900.0));
  float h = texture2D(uSkins, u * cabTile(k)).r;
  if (k == 7) { vec2 q = abs(fract(vec2(u.x + u.y, u.x - u.y) * 13.0) - 0.5); h = h * 0.1 + 9.0 * smoothstep(0.0, 0.32, 0.5 - max(q.x, q.y)); }
  if (k == 5) { vec2 q = (fract(u * 170.0) - 0.5); h -= 1.6 * (1.0 - smoothstep(0.2, 0.3, length(q))); }
  return h;
}
float cabDeep(int k) { return k == 1 || k == 5 ? 0.00022 : k == 2 ? 0.0001 : k == 3 ? 0.00006 : k == 4 ? 0.00002 : k == 6 ? 0.00012 : k == 7 ? 0.0006 : k == 8 ? 0.0001 : k == 10 ? 0.0009 : k == 11 ? 0.00022 : 0.0; }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
// (nothing in a car is quite black: its shape still shows in the shade)
if (vSkin.w < 19.0) diffuseColor.rgb = diffuseColor.rgb * 0.93 + vec3(0.017, 0.0165, 0.016);
int cabK = int(vSkin.w + 0.5); float cabV = cabK > 0 && cabK < 20 ? cabH(vUvC, cabK) : 0.5;
if (cabK == 1 || cabK == 5 || cabK == 6) diffuseColor.rgb *= 0.8 + 0.24 * clamp(cabV, 0.0, 1.0);
else if (cabK == 7) diffuseColor.rgb *= 0.62 + 0.044 * cabV;
else if (cabK == 2) diffuseColor.rgb *= 0.72 + 0.5 * cabV;
else if (cabK == 3) diffuseColor.rgb *= 0.35 + 1.25 * cabV * cabV;
else if (cabK == 8) diffuseColor.rgb *= 0.6 + 0.6 * cabV;
else if (cabK == 4) diffuseColor.rgb *= 0.86 + 0.28 * cabV;
else if (cabK == 9) diffuseColor.rgb *= 0.42 + 1.1 * cabV * cabV + 0.15 * sin(vUvC.y * 90.0 + cabV * 5.0);
if (cabK == 5) diffuseColor.rgb *= smoothstep(-1.2, 0.0, cabV);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(vSkin.x + (cabK == 1 || cabK == 4 ? (0.5 - cabV) * 0.22 : 0.0), 0.05, 1.0);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSkin.y;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{ float deep = cabDeep(cabK);
  if (deep > 0.0) {
    vec2 ux = dFdx(vUvC), uy = dFdy(vUvC); float dx = (cabH(vUvC + ux, cabK) - cabV) * deep, dy = (cabH(vUvC + uy, cabK) - cabV) * deep;
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * faceDirection;
    normal = normalize(abs(det) * normal - sign(det) * (dx * r1 + dy * r2));
  } }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
if (cabK == 20) totalEmissiveRadiance += vColor.rgb * (0.55 + 1.9 * uNight);
else {
  // the gauges and the ambient light on what's near them (night), a suede's soft edge
  vec3 to = uGlowP - vCab; totalEmissiveRadiance += diffuseColor.rgb * uGlowC * uNight * 0.05 / (0.09 + dot(to, to)) + diffuseColor.rgb * uNight * 0.02;
  if (cabK == 2) totalEmissiveRadiance += diffuseColor.rgb * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * 0.16 * (1.0 - uNight);
}`)
      // the sun, only through the glass; the sky, as much as it sees of it
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace("getPointLightInfo( pointLight, geometryPosition, directLight );", "getPointLightInfo( pointLight, geometryPosition, directLight );\ndirectLight.color *= 0.05; // (lamps outside, a glow of your own: its roof and doors keep nearly all of it out)").replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= cabinSun(vCab, normalize(mat3(uCab) * inverseTransformDirection(directLight.direction, viewMatrix))) * smoothstep(0.1, 0.3, vSkin.z);"))
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= vSkin.z * 1.75; reflectedLight.indirectSpecular *= vSkin.z * vSkin.z * (0.3 + 0.7 * metalnessFactor);")
      .replace("uniform vec4 uRoof, uSide;", "uniform vec4 uRoof, uSide; uniform mat4 uCab;");
  };
  m.customProgramCacheKey = () => "cabin3";
  return (cabin = m);
}

/** The glass: a light tint, the sky lying softly on it, a dark edge; and the mirrors. aGlass: how near its edge (m), 0; or in a mirror how far across (m), 2 and how far up (−½ … ½). */
export function glassMat() {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uNight: CAB.uNight, uCab: CAB.uCab, uTint: { value: new THREE.Color("#0b1a16") }, uSky: { value: new THREE.Color("#a9cdea") }, uLow: { value: new THREE.Color("#5c6258") }, uRush: { value: 0 } },
    vertexShader: `attribute vec2 aGlass; varying vec2 vG; varying vec3 vN, vP, vV; uniform mat4 uCab;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vG = aGlass; vP = (uCab * w).xyz; vN = mat3(uCab) * mat3(modelMatrix) * normal; vV = vP - (uCab * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec2 vG; varying vec3 vN, vP, vV; uniform float uNight, uRush; uniform vec3 uTint, uSky, uLow;
void main() {
  vec3 v = normalize(vV), n = normalize(vN); if (dot(n, v) > 0.0) n = -n;
  vec3 r = reflect(v, n), sky = mix(uSky, vec3(0.012, 0.022, 0.05), uNight);
  if (vG.y > 0.5) {
    // a mirror: the sky, the trees far off and the road running away behind you, as your head finds them in it
    vec2 m = vec2(vG.x, (vG.y - 2.0) * 0.1) + vec2(0.0, -0.012); float below = max(1e-4, -m.y), far = 0.0035 / below;
    vec3 night = vec3(0.01, 0.014, 0.02), ground = mix(uLow, night, uNight), road = mix(vec3(0.075, 0.078, 0.085), night, uNight);
    float w = fwidth(m.x) + 1e-5, along = far * 34.0 - uRush, hill = 0.004 + 0.0025 * sin(m.x * 90.0) + 0.0015 * sin(m.x * 213.0 + 1.0);
    vec3 up = mix(sky * 1.06, sky * 0.72, smoothstep(0.0, 0.05, m.y));
    vec3 c = mix(ground * 0.6, up, smoothstep(hill - w, hill + w, m.y));
    float side = abs(m.x) - below * 2.6;
    vec3 low = mix(road, ground, smoothstep(-w, w, side));
    low = mix(low, vec3(0.7) * (1.0 - 0.9 * uNight), (1.0 - smoothstep(0.0, w * 2.0, abs(side + below * 0.22) - below * 0.07)) * 0.8 + (1.0 - smoothstep(0.0, w * 2.0, abs(m.x) - below * 0.07)) * step(0.55, fract(along)) * smoothstep(0.002, 0.006, below) * 0.8);
    c = mix(c, low, smoothstep(-0.0004, 0.0004, -m.y));
    c *= 0.86;
    gl_FragColor = vec4(c, 1.0);
  } else {
    float f = 0.03 + 0.5 * pow(1.0 - abs(dot(n, v)), 4.0), up = smoothstep(-0.2, 0.7, r.y);
    // the dash's own faint picture in it, low down; the frit: solid at the edge, then fading out
    vec3 c = sky * f * (0.35 + 0.65 * up);
    float e = vG.x, a = max(1.0 - smoothstep(0.006, 0.009, e), 0.62 * pow(1.0 - smoothstep(0.0, 0.03, e), 1.5));
    gl_FragColor = vec4(mix(c, vec3(0.006), a), max(a, 0.07));
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  m.name = "CabinGlass";
  return m;
}

/**
 * The gauges: one flat sheet with everything on it that moves done in the shader, so a frame costs a few numbers and no
 * canvas. aDo: what a corner's piece does (0 stays, 1 a needle, 2 a figure, 3 a light or a stretch of a bar), which number
 * of uV it goes by, and two of its own (a needle: its turn at 0 and at 1; a figure: how wide one is in the picture; a
 * light: from which number up it's lit, how bright it is unlit). aAt: a needle's middle, and which panel it's on
 * (uPanel: where each stands, so they're all one draw).
 */
export const GAUGE_VALUES = 24, GAUGE_PANELS = 8;
export function gaugeMat(map) {
  const m = new THREE.ShaderMaterial({
    transparent: true, polygonOffset: true, polygonOffsetFactor: -1,
    uniforms: { map: { value: map }, uV: { value: new Float32Array(GAUGE_VALUES) }, uNight: CAB.uNight, uPanel: { value: Array.from({ length: GAUGE_PANELS }, () => new THREE.Matrix4()) } },
    vertexShader: `attribute vec4 aDo; attribute vec3 aAt; attribute vec3 color; uniform mat4 uPanel[${GAUGE_PANELS}]; varying vec2 vU; varying vec3 vC; varying float vOn, vLay; uniform float uV[${GAUGE_VALUES}];
void main() {
  vec3 p = position; vU = uv; vC = color; vOn = 1.0; vLay = aDo.x; int k = int(aDo.y + 0.5); float v = uV[k];
  if (aDo.x > 0.5 && aDo.x < 1.5) { float a = mix(aDo.z, aDo.w, v), c = cos(a), s = sin(a); vec2 q = p.xy - aAt.xy; p.xy = aAt.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c); }
  else if (aDo.x > 1.5 && aDo.x < 2.5) vU.x += floor(v + 0.5) * aDo.z;
  else if (aDo.x > 2.5) vOn = v > aDo.z ? 1.0 : aDo.w;
  gl_Position = projectionMatrix * modelViewMatrix * uPanel[int(aAt.z + 0.5)] * vec4(p, 1.0);
}`,
    fragmentShader: `varying vec2 vU; varying vec3 vC; varying float vOn, vLay; uniform sampler2D map; uniform float uNight;
void main() {
  vec4 t = vLay > 0.5 && vLay < 1.5 || vLay > 2.5 ? vec4(1.0) : texture2D(map, vU);
  gl_FragColor = vec4(t.rgb * vC * vOn * mix(1.25, 0.8, uNight), t.a);
  if (gl_FragColor.a < 0.02) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  m.name = "CabinGauges";
  return m;
}
