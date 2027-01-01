// The Sendling athletes, drawn (the shared standard for every sport): each at the model's own full detail, in a handful
// of instanced draws for a whole match. The body and its face (the eyes follow the ball); limbs that bend, laid along
// motion.js's curves in the vertex shader; mittens, shoes, studs or skates; and the kit, cut from the round body in the
// fragment shader, so its collar, hems, trim and numbers are sharp from any distance: woven cloth with creases in it, a
// number on the back. Everything takes the scene's light, its shadows and its reflections (engine/cinema.js).
//
//   const A = createAthletes(scene, { cap: 48 });   A.tint(colors) → tint
//   A.begin();   A.put(M, look);   …   A.end();        M: motion.js; look: { tint, kit, style, number, head, gear, feet, glove }
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { breath } from "../../engine/breath.js";
import { fileUrl, getManifest, loadGLB } from "../assets.js";
import { SKATE_LIFT, athleteParts, bladeGeometry, brimGeometry, cageGeometry, gearGeometry, gloveGeometry, limbGeometry, shoeGeometry, studsGeometry } from "./parts.js";

const NOISE = /* glsl */ `
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
/* the light's normal, tipped by a height field h (its screen derivatives): creases, weave, grain */
vec3 bumped(vec3 n, vec3 eye, float h) {
  vec3 dx = dFdx(eye), dy = dFdy(eye), r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}`;

/** Patches a material's shader: `vert` and `frag` are [chunk, code after it] pairs, `pars` what both declare. */
function patch(m, key, { pars = "", vpars = "", fpars = "", vert = [], frag = [], uniforms = {} }) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${pars}\n${vpars}`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${pars}\n${fpars}`);
    for (const [at, code] of vert) sh.vertexShader = sh.vertexShader.replace(`#include <${at}>`, `#include <${at}>\n${code}`);
    for (const [at, code] of frag) sh.fragmentShader = sh.fragmentShader.replace(`#include <${at}>`, `#include <${at}>\n${code}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

// --- the body -------------------------------------------------------------------------------------------------------
const TINT = `aSlot < 0.5 || aSlot > 3.5 ? vec3(1.0) : aSlot < 1.5 ? aTintP : aSlot < 2.5 ? aTintS : aTintA`;
function skinMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.32 });
  m.name = "AthleteSkin";
  return patch(m, "athSkin2", {
    vpars: "attribute float aSlot; attribute vec3 aEye; attribute vec3 aTintP; attribute vec3 aTintS; attribute vec3 aTintA; attribute vec4 aLook; varying float vSlot; varying vec3 vO, vEye, vLid; varying vec3 vGaze;",
    fpars: `varying float vSlot; varying vec3 vO, vEye, vLid; varying vec3 vGaze; float eyeOn = 0.0, glint = 0.0;\n${NOISE}`,
    vert: [
      ["begin_vertex", `vSlot = aSlot; vO = position;
      vEye = aEye; vLid = aTintP * 0.86; vGaze = vec3(aLook.xy, fract(aLook.z));
      if (aLook.z > 0.999 && aSlot > 2.5 && aSlot < 3.5 && position.y > 1.12) transformed *= 0.0; // (the crown goes under a cap or a helmet)`],
      ["color_vertex", `vColor.rgb *= ${TINT};`],
    ],
    frag: [
      ["color_fragment", `if (vSlot > 4.5) {
        // the eye: a wet white, a deep pupil with a thin ring of the Sendling's own light in it, two glints, a lid
        vec3 e = normalize(vEye), g = normalize(vec3(vGaze.x * 0.62, vGaze.y * 0.5 - 0.06, 1.0)), sx = normalize(cross(vec3(0.0, 1.0, 0.0), g)), sy = cross(g, sx);
        float r = acos(clamp(dot(e, g), -1.0, 1.0)), w = fwidth(r) + 1e-4, on = smoothstep(0.52 + w, 0.52 - w, r);
        vec2 q = vec2(dot(e, sx), dot(e, sy));
        vec3 iris = mix(vec3(0.012, 0.014, 0.012), vLid * 0.55 + 0.02, smoothstep(0.36, 0.47, r) * smoothstep(0.53, 0.47, r) * 0.75);
        diffuseColor.rgb = mix(vec3(0.93, 0.95, 0.93) * (0.8 + 0.2 * smoothstep(1.5, 0.6, r)), iris, on);
        glint = smoothstep(0.125 + w, 0.125 - w, length(q - vec2(0.17, 0.2))) + 0.7 * smoothstep(0.06 + w, 0.06 - w, length(q - vec2(-0.16, -0.17)));
        float lid = mix(0.8, -1.05, vGaze.z) - 0.1 * e.x * e.x, lw = fwidth(e.y) + 1e-4, shut = smoothstep(lid - lw, lid + lw, e.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vLid, shut); glint *= 1.0 - shut; eyeOn = 1.0 - shut;
      }`],
      ["roughnessmap_fragment", "if (vSlot > 4.5) roughnessFactor = mix(0.45, 0.06, eyeOn); else if (vSlot > 3.5) roughnessFactor = 0.6;"],
      ["normal_fragment_maps", "if (vSlot < 3.5) normal = bumped(normal, vViewPosition, -0.00016 * vnoise(vO * 260.0) * smoothstep(0.0035, 0.001, fwidth(vO.y)));"],
      ["emissivemap_fragment", "if (vSlot > 4.5) totalEmissiveRadiance += vec3(1.1) * glint;"],
    ],
  });
}

// --- the kit --------------------------------------------------------------------------------------------------------
// the shirt's line: under the chin in front (the face stays clear), up to the shoulders round the back
const KIT = `
attribute vec3 aShirt; attribute vec3 aTrim; attribute vec3 aShort; attribute vec4 aNum;
varying vec3 vO; varying vec3 vShirt; varying vec3 vTrim; varying vec3 vShort; varying vec4 vNum;`;
function kitMaterial(digits) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.78, metalness: 0, sheen: 0.55, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ffffff"), side: THREE.DoubleSide, alphaToCoverage: true });
  m.name = "AthleteKit";
  return patch(m, "athKit1", {
    uniforms: { uDigits: { value: digits } },
    vpars: KIT,
    fpars: `uniform sampler2D uDigits; varying vec3 vO; varying vec3 vShirt; varying vec3 vTrim; varying vec3 vShort; varying vec4 vNum;\n${NOISE}
    float kCrease = 0.0;
    float edge(float d) { return clamp(d / max(fwidth(d), 1e-5) + 0.5, 0.0, 1.0); }`,
    vert: [["begin_vertex", `vO = position; vShirt = aShirt; vTrim = aTrim; vShort = aShort; vNum = aNum;
      transformed += normal * (0.02 + 0.012 * smoothstep(0.56, 0.5, position.y) * smoothstep(0.44, 0.5, position.y));`]],
    frag: [
      ["color_fragment", `
      float th = abs(atan(vO.x, vO.z)), top = mix(0.485, 1.13, smoothstep(0.82, 1.5, th)), hem = 0.5;
      float inShirt = min(vO.y - hem, top - vO.y), inShort = min(vO.y - 0.3, hem - vO.y);
      float cover = edge(max(inShirt, inShort));
      if (cover < 0.02) discard;
      diffuseColor.a = cover;
      float shirt = edge(inShirt), style = vNum.w;
      vec3 cloth = vShirt;
      if (style > 0.5 && style < 1.5) cloth = mix(cloth, vTrim, edge(0.045 - abs(vO.y - 0.66)) + edge(0.012 - abs(vO.y - 0.735))); // hockey's waist bands
      else if (style > 1.5 && style < 2.5) { float s = abs(fract(th * 9.0) - 0.5) / 9.0 * 0.5; cloth = mix(cloth, vTrim, 0.75 * edge(0.0035 - s)); } // pinstripes
      else if (style > 2.5) cloth = mix(cloth, vTrim, edge(vO.y - 0.94 - 0.05 * cos(th * 2.0))); // football's yoke
      else cloth = mix(cloth, vTrim, edge(0.075 - abs(th - 1.62 - 0.12 * (vO.y - 0.8)))); // the panel down the side
      // the trim round the collar and the hem, and a stitched line inside it
      cloth = mix(cloth, vTrim, edge(0.022 - (top - vO.y)));
      cloth *= 1.0 - 0.22 * edge(0.0018 - abs(top - vO.y - 0.03)) - 0.22 * edge(0.0018 - abs(vO.y - hem - 0.018));
      // the number on the back
      if (vO.z < 0.0 && vNum.x > -0.5) {
        vec2 q = vec2(0.5 - atan(vO.x, -vO.z) / 0.98, (vO.y - 0.6) / 0.38);
        float two = step(0.5, vNum.x), n = q.x * 2.0 - (two > 0.5 ? 0.0 : 0.5), cell = floor(n), dig = two < 0.5 ? vNum.y : cell < 0.5 ? vNum.x : vNum.y;
        if (q.y > 0.0 && q.y < 1.0 && n > 0.0 && n < (two > 0.5 ? 2.0 : 1.0)) {
          vec4 t = textureGrad(uDigits, vec2((dig + fract(n)) / 10.0, q.y), dFdx(q) * vec2(0.2, 1.0), dFdy(q) * vec2(0.2, 1.0));
          cloth = mix(cloth, mix(vShirt * 0.35, vTrim, t.r), t.a);
        }
      }
      vec3 shorts = mix(vShort, vTrim, edge(0.06 - abs(th - 1.6)));
      shorts = mix(shorts, vShort * 0.8, edge(0.024 - (hem - vO.y)) * 0.5);
      diffuseColor.rgb = mix(shorts, cloth, shirt);
      // the cloth itself: soft creases, tighter where it's pulled in at the waist, and a knit you only see close up
      float pull = 0.35 + 0.65 * smoothstep(0.8, 0.5, vO.y);
      kCrease = vnoise(vec3(vO.x * 9.0, vO.y * 4.0 + vO.x * 3.0, vO.z * 9.0)) * pull + 0.45 * vnoise(vec3(vO.x * 21.0, vO.y * 11.0, vO.z * 21.0)) * pull;
      diffuseColor.rgb *= 0.9 + 0.16 * kCrease;
      if (!gl_FrontFacing) diffuseColor.rgb *= 0.35;`],
      ["normal_fragment_maps", `{
        float near = smoothstep(0.0011, 0.0005, fwidth(vO.y)), knit = (sin(vO.y * 1500.0) * sin(atan(vO.x, vO.z) * 760.0)) * near;
        normal = bumped(normal, vViewPosition, -0.02 * kCrease - 0.00035 * knit);
      }`],
    ],
  });
}
/** Headwear: a cap, a helmet, a headband or a visor's band, cut from the same round body. */
function headMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0, side: THREE.DoubleSide, alphaToCoverage: true });
  m.name = "AthleteHead";
  return patch(m, "athHead1", {
    vpars: "attribute vec3 aShirt; attribute vec3 aTrim; attribute float aKind; varying vec3 vO; varying vec3 vShirt; varying vec3 vTrim; varying float vKind;",
    fpars: `varying vec3 vO; varying vec3 vShirt; varying vec3 vTrim; varying float vKind;\n${NOISE}
    float edge(float d) { return clamp(d / max(fwidth(d), 1e-5) + 0.5, 0.0, 1.0); }`,
    vert: [["begin_vertex", `vO = position; vShirt = aShirt; vTrim = aTrim; vKind = aKind;
      transformed += normal * (aKind > 1.5 && aKind < 2.5 ? 0.062 : aKind < 1.5 ? 0.034 : 0.03);`]],
    frag: [
      ["color_fragment", `
      float th = abs(atan(vO.x, vO.z)), low = vKind < 1.5 ? 1.35 : mix(1.33, 0.98, smoothstep(0.85, 1.5, th)), in1 = vO.y - low;
      if (vKind > 2.5) in1 = 0.042 - abs(vO.y - 1.36); // a headband, a visor
      float cover = edge(in1);
      if (vKind < 0.5 || cover < 0.02) discard;
      diffuseColor.a = cover;
      diffuseColor.rgb = vKind > 2.5 ? vTrim : vShirt;
      if (vKind > 1.5 && vKind < 2.5) diffuseColor.rgb = mix(diffuseColor.rgb, vTrim, edge(0.05 - abs(vO.x)) + edge(0.014 - in1)); // the helmet's stripe and its edge
      else if (vKind < 1.5) { float s = abs(fract(atan(vO.x, vO.z) * 0.9549 + 0.5) - 0.5); diffuseColor.rgb *= 1.0 - 0.3 * edge(0.006 - s * max(0.1, length(vO.xz))); } // the cap's six panels
      if (!gl_FrontFacing) diffuseColor.rgb *= 0.25;`],
      ["roughnessmap_fragment", "if (vKind > 1.5 && vKind < 2.5) roughnessFactor = 0.16;"],
      ["normal_fragment_maps", "if (vKind < 1.5 || vKind > 2.5) normal = bumped(normal, vViewPosition, -0.0006 * vnoise(vO * 260.0));"],
    ],
  });
}
function digitsTexture() {
  const W = 160, H = 200, cv = document.createElement("canvas");
  (cv.width = W * 10), (cv.height = H);
  const c = cv.getContext("2d");
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.font = `900 178px "Arial Narrow", "Helvetica Neue", Impact, sans-serif`;
  for (let k = 0; k < 10; k++) {
    c.save();
    c.beginPath(), c.rect(k * W, 0, W, H), c.clip();
    // (r: 1 the digit, 0 its outline)
    (c.strokeStyle = "#000"), (c.lineWidth = 20), c.strokeText(k, k * W + W / 2, H / 2 + 8, W - 26);
    (c.fillStyle = "#f00"), c.fillText(k, k * W + W / 2, H / 2 + 8, W - 26);
    c.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

// --- the limbs ------------------------------------------------------------------------------------------------------
const LIMB = /* glsl */ `
attribute vec2 aPart; attribute vec3 iA; attribute vec3 iB; attribute vec3 iC; attribute vec4 iR; attribute vec2 iCut;
void limb(out vec3 at, out vec3 n) {
  float t = aPart.x < 0.5 ? position.y * iCut.x : aPart.x < 1.5 ? mix(iCut.x - 0.06, iCut.y + 0.06, position.y) : mix(iCut.y, 1.0, position.y);
  float u = 1.0 - t;
  vec3 c = u * u * iA + 2.0 * u * t * iC + t * t * iB, d = normalize(2.0 * u * (iC - iA) + 2.0 * t * (iB - iC) + vec3(1e-5));
  vec3 w = cross(iB - iA, iC - iA);
  w = dot(w, w) < 1e-10 ? cross(d, abs(d.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)) : w;
  vec3 x = normalize(w - d * dot(w, d)), y = cross(d, x);
  float skin = mix(iR.y, iR.y * 0.92, t), r = skin;
  if (aPart.x < 0.5) r = iR.x * (0.94 + 0.14 * position.y);
  else if (aPart.x > 1.5) r = iR.z * (1.05 - 0.07 * position.y);
  if (aPart.y > 0.5 && (aPart.y < 1.5 || aPart.y > 3.5)) r = skin * 0.98; // a hem's inside edge
  vec3 o = x * position.x + y * position.z;
  at = c + o * r;
  n = aPart.y > 2.5 && aPart.y < 3.5 || aPart.y > 0.5 && aPart.y < 1.5 ? d : aPart.y > 0.5 ? -d : o;
}`;
function limbMaterials() {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.6, metalness: 0, clearcoat: 0.0, side: THREE.DoubleSide });
  m.name = "AthleteLimb";
  patch(m, "athLimb1", {
    vpars: `${LIMB}\nattribute vec3 iU; attribute vec3 iS; attribute vec3 iL; attribute vec3 iT; varying vec3 vLimb; varying vec3 vKitT; varying vec3 vAt; varying float vWhich;`,
    fpars: `varying vec3 vLimb; varying vec3 vKitT; varying vec3 vAt; varying float vWhich;\n${NOISE}`,
    vert: [
      ["beginnormal_vertex", "vec3 lAt, lN; limb(lAt, lN); objectNormal = lN;"],
      ["begin_vertex", "transformed = lAt; vWhich = aPart.x; vAt = vec3(position.x, position.y, position.z); vLimb = aPart.x < 0.5 ? iU : aPart.x < 1.5 ? iS : iL; vKitT = iT;"],
    ],
    frag: [
      ["color_fragment", `
      vec3 lc = vLimb; float w = fwidth(vAt.y) + 1e-5;
      if (vWhich < 0.5) lc = mix(lc, vKitT, smoothstep(0.91 - w, 0.91 + w, vAt.y));           // the sleeve's cuff
      else if (vWhich > 1.5) lc = mix(lc, vKitT, (smoothstep(0.1 - w, 0.1 + w, vAt.y) - smoothstep(0.2 - w, 0.2 + w, vAt.y)) + (smoothstep(0.3 - w, 0.3 + w, vAt.y) - smoothstep(0.36 - w, 0.36 + w, vAt.y))); // the sock's bands
      float lCr = vnoise(vec3(vAt.xz * 2.0, vAt.y * 5.0)), cloth = vWhich > 0.5 && vWhich < 1.5 ? 0.0 : 1.0;
      diffuseColor.rgb = lc * (1.0 - cloth * 0.12 * lCr);`],
      ["roughnessmap_fragment", "roughnessFactor = vWhich > 0.5 && vWhich < 1.5 ? 0.42 : 0.82;"],
      ["normal_fragment_maps", "if (vWhich < 0.5 || vWhich > 1.5) normal = bumped(normal, vViewPosition, -0.005 * vnoise(vec3(vAt.xz * 1.7, vAt.y * 4.0)) - 0.0005 * sin(vAt.y * 160.0) * step(1.5, vWhich) * smoothstep(0.008, 0.003, fwidth(vAt.y)));"],
    ],
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  patch(depth, "athLimbDepth1", { vpars: LIMB, vert: [["begin_vertex", "vec3 lAt, lN; limb(lAt, lN); transformed = lAt;"]] });
  return { m, depth };
}
function shoeMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  m.name = "AthleteShoe";
  return patch(m, "athShoe1", {
    vpars: "attribute float aSlot; attribute vec3 aShoe; attribute vec3 aStripe; attribute vec3 aSole; varying float vSlot; varying vec3 vO; varying vec3 vShoe; varying vec3 vStripe; varying vec3 vSole;",
    fpars: `varying float vSlot; varying vec3 vO; varying vec3 vShoe; varying vec3 vStripe; varying vec3 vSole;\n${NOISE}
    float edge(float d) { return clamp(d / max(fwidth(d), 1e-5) + 0.5, 0.0, 1.0); }`,
    vert: [["begin_vertex", "vSlot = aSlot; vO = position; vShoe = aShoe; vStripe = aStripe; vSole = aSole;"]],
    frag: [
      ["color_fragment", `
      vec3 sc = vShoe;
      if (vSlot < 1.5) {
        // Send's bolt down each side, a toe cap, a heel tab, the stitching round them
        float q = vO.z * 0.9 + vO.y * 0.75, b = abs(vO.x) > 0.05 ? max(edge(0.011 - abs(q - 0.092)), edge(0.011 - abs(q - 0.128))) * edge(vO.y - 0.045) * edge(0.112 - vO.y) : 0.0;
        sc = mix(sc, vStripe, b);
        sc = mix(sc, vShoe * 0.62, edge(vO.z - 0.188 + 0.04 * vO.y));
        sc = mix(sc, vStripe, edge(-0.128 - vO.z));
        sc *= 1.0 - 0.35 * edge(0.0016 - abs(vO.z - 0.18 + 0.04 * vO.y));
      } else sc = vSlot < 2.5 ? vSole : vStripe;
      diffuseColor.rgb = sc;`],
      ["roughnessmap_fragment", "if (vSlot > 1.5) roughnessFactor = 0.75;"],
      ["normal_fragment_maps", "if (vSlot < 1.5) normal = bumped(normal, vViewPosition, -0.0007 * vnoise(vO * 240.0)); else if (vSlot < 2.5) normal = bumped(normal, vViewPosition, 0.0012 * sin(vO.y * 420.0) * smoothstep(0.003, 0.001, fwidth(vO.y)));"],
    ],
  });
}

const HEAD = { cap: 1, helmet: 2, headband: 3, visor: 4 };
const STYLE = { plain: 0, bands: 1, pinstripe: 2, yoke: 3 };
const M4 = new THREE.Matrix4(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), X = new THREE.Vector3(), Z = new THREE.Vector3();

export function createAthletes(scene, { cap = 48, gltf: given = null, shadows = true } = {}) {
  const root = new THREE.Group();
  root.name = "athletes";
  scene.add(root);
  const colors = new Map(), col = (hex) => colors.get(hex) ?? (colors.set(hex, new THREE.Color(hex)), colors.get(hex));
  let kit = null, n = 0;
  const N = {}; // what's been packed of each part this frame
  const inst = (len, size) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * len * size), size);
    return a.setUsage(THREE.DynamicDrawUsage);
  };
  const ready = (async () => {
    const man = getManifest(), gltf = given ?? (man.avatar?.file ? await loadGLB(fileUrl(man.avatar.file)) : null);
    if (!gltf) return false;
    const parts = athleteParts(gltf, man.avatar?.height ?? 1.8);
    await breath();
    const K = { tints: { ...parts.tints }, all: [], attr: {}, mesh: {} };
    for (const [slot, hex] of Object.entries(man.avatar?.tintDefaults ?? {})) K.tints[{ Tint_Primary: "primary", Tint_Secondary: "secondary", Tint_Accent: "accent" }[slot]] = hex;
    const mesh = (name, geo, mat, count = 1, matrix = null) => {
      const m = new THREE.InstancedMesh(geo, mat, cap * count);
      m.name = `athlete-${name}`;
      if (matrix) m.instanceMatrix = matrix;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = shadows;
      root.add(m);
      K.mesh[name] = m;
      return m;
    };
    const at = (geo, name, a) => (geo.setAttribute(name, a), a);
    const a = K.attr;
    Object.assign(a, { p: inst(1, 3), s: inst(1, 3), a: inst(1, 3), look: inst(1, 4), shirt: inst(1, 3), trim: inst(1, 3), short: inst(1, 3), num: inst(1, 4) });
    // the body, the kit over it, the headwear: one matrix for all three
    at(parts.body, "aTintP", a.p), at(parts.body, "aTintS", a.s), at(parts.body, "aTintA", a.a), at(parts.body, "aLook", a.look);
    const body = mesh("body", parts.body, skinMaterial()), shell = parts.shell, head = mergeGeometries([shell.index ? shell.toNonIndexed() : shell, parts.dome.toNonIndexed()]);
    at(shell, "aShirt", a.shirt), at(shell, "aTrim", a.trim), at(shell, "aShort", a.short), at(shell, "aNum", a.num);
    at(head, "aShirt", (a.headA = inst(1, 3))), at(head, "aTrim", (a.headB = inst(1, 3))), at(head, "aKind", (a.headK = inst(1, 1)));
    await breath();
    mesh("kit", shell, kitMaterial(digitsTexture()), 1, body.instanceMatrix);
    mesh("head", head, headMaterial());
    // the mittens (or gloves): a colour each
    const mittMat = new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    for (const i of [0, 1]) {
      await breath();
      const g = parts.mitts[i];
      g.deleteAttribute("color");
      const m = mesh(`mitt${i}`, g, mittMat);
      m.instanceColor = inst(1, 3);
      // the shoes
      const s = shoeGeometry();
      for (const [k, name] of [["shoe", "aShoe"], ["stripe", "aStripe"], ["sole", "aSole"]]) at(s, name, (a[`${k}${i}`] = inst(1, 3)));
      mesh(`shoe${i}`, s, (K.shoeMat ??= shoeMaterial()));
    }
    await breath();
    const steel = new THREE.MeshStandardMaterial({ color: "#dfe5ec", roughness: 0.18, metalness: 0.95 });
    mesh("studs", studsGeometry(), new THREE.MeshStandardMaterial({ color: "#e9ece6", roughness: 0.4 }), 2);
    mesh("blade", bladeGeometry(), steel, 2);
    const brim = mesh("brim", brimGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }));
    brim.instanceColor = inst(1, 3);
    mesh("cage", cageGeometry(), steel);
    for (const g of ["bat", "racket", "stick", "putter"]) await breath(), mesh(g, gearGeometry(g), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: g === "putter" ? 0.7 : 0.05, clearcoat: 0.7, clearcoatRoughness: 0.2 }));
    await breath();
    mesh("glove", gloveGeometry(), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, clearcoat: 0.18, clearcoatRoughness: 0.5, side: THREE.DoubleSide }));
    await breath();
    // the limbs: four an athlete
    const lg = limbGeometry(), lm = limbMaterials();
    for (const [k, size] of [["iA", 3], ["iB", 3], ["iC", 3], ["iR", 4], ["iCut", 2], ["iU", 3], ["iS", 3], ["iL", 3], ["iT", 3]]) at(lg, k, (a[k] = inst(4, size)));
    lg.instanceCount = 0;
    const limbs = new THREE.Mesh(lg, lm.m);
    limbs.name = "athlete-limbs";
    limbs.customDepthMaterial = lm.depth;
    limbs.frustumCulled = false;
    limbs.castShadow = limbs.receiveShadow = shadows;
    root.add((K.limbs = limbs));
    kit = K;
    return true;
  })().catch((e) => (console.warn("athletes: could not be built", e), false));

  const next = (name) => {
    const i = N[name] ?? 0;
    N[name] = i + 1;
    return kit.mesh[name].instanceMatrix.count > i ? i : -1;
  };
  const place = (name, pos, quat, color = null) => {
    const i = next(name);
    if (i < 0) return -1;
    const m = kit.mesh[name];
    m.setMatrixAt(i, M4.compose(pos, quat, ONE));
    if (color) m.instanceColor.setXYZ(i, color.r, color.g, color.b);
    return i;
  };
  const set = (a, i, c) => a.setXYZ(i, c.r, c.g, c.b);

  return {
    ready,
    root,
    get on() {
      return Boolean(kit);
    },
    /** A Sendling's colours ({ primary, secondary, accent }) as the athletes take them. */
    tint(c) {
      const d = kit?.tints ?? { primary: "#9ee81f", secondary: "#c6ff5e", accent: "#14170f" };
      return { p: new THREE.Color(c?.primary ?? d.primary), s: new THREE.Color(c?.secondary ?? d.secondary), a: new THREE.Color(c?.accent ?? d.accent) };
    },
    begin() {
      n = 0;
      for (const k of Object.keys(N)) N[k] = 0;
    },
    /**
     * One athlete: how they're moving (motion.js), and their look: { tint, kit { shirt, trim, shorts, socks, shoe },
     * style, number, head ("cap" | "helmet" | "headband" | "visor" | null), cage, gear, feet ("studs" | "skates" |
     * null), sleeves ("long" | "short"), gloves (a colour, or null: their own mittens), mitt (true: a fielder's glove on the left) }.
     */
    put(M, k) {
      if (!kit || n >= cap) return;
      const a = kit.attr, i = n++, K = k.kit, shirt = col(K.shirt), trim = col(K.trim), head = HEAD[k.head] ?? 0, num = k.number ?? -1, t = k.tint;
      kit.mesh.body.setMatrixAt(i, M.body.m);
      set(a.p, i, t.p), set(a.s, i, t.s), set(a.a, i, t.a);
      set(a.shirt, i, shirt), set(a.trim, i, trim), set(a.short, i, col(K.shorts));
      a.look.setXYZW(i, M.gaze[0], M.gaze[1], (head === 1 || head === 2 ? 1 : 0) + 0.98 * M.blink, head);
      a.num.setXYZW(i, num < 0 ? -1 : Math.floor(num / 10) % 10 || -0.4, num < 0 ? 0 : num % 10, 0, STYLE[k.style] ?? 0);
      const long = k.sleeves === "long", skates = k.feet === "skates";
      for (const s of [0, 1]) {
        const glove = k.gloves ? col(k.gloves) : null;
        if (!s && k.mitt) place("glove", M.mitt[0].pos, M.mitt[0].quat);
        else place(`mitt${s}`, M.mitt[s].pos, M.mitt[s].quat, glove ?? t.s);
        V.copy(M.shoe[s].pos);
        if (skates) V.add(X.set(0, SKATE_LIFT, 0).applyQuaternion(M.shoe[s].quat));
        else if (k.feet === "studs") V.add(X.set(0, 0.012, 0).applyQuaternion(M.shoe[s].quat));
        const j = place(`shoe${s}`, V, M.shoe[s].quat);
        if (j >= 0) set(a[`shoe${s}`], j, col(K.shoe)), set(a[`stripe${s}`], j, col(K.shoe === K.trim ? K.shirt : K.trim)), set(a[`sole${s}`], j, col(k.feet === "studs" ? "#9ee81f" : skates ? "#1c2a1f" : "#f4f6f0"));
        if (skates) place("blade", M.shoe[s].pos, M.shoe[s].quat);
        else if (k.feet === "studs") place("studs", V, M.shoe[s].quat);
        // the arm, then the leg on this side: how thick each sleeve of it is, where it ends, its colours
        for (const [L, r, cut, up, low] of [
          [M.limb[s], [long ? 0.093 : 0.104, 0.069, glove ? 0.09 : 0.074], [long ? 0.9 : 0.5, glove ? 0.8 : 0.84], shirt, glove ?? (k.head === "headband" || k.head === "visor" ? trim : t.p)],
          [M.limb[2 + s], [0.128, 0.076, 0.089], [0.4, 0.52], col(K.shorts), col(K.socks)],
        ]) {
          const q = N.limbs ?? 0;
          N.limbs = q + 1;
          a.iA.setXYZ(q, L.a.x, L.a.y, L.a.z), a.iB.setXYZ(q, L.b.x, L.b.y + (skates && L === M.limb[2 + s] ? SKATE_LIFT * 0.8 : 0), L.b.z), a.iC.setXYZ(q, L.c.x, L.c.y, L.c.z);
          a.iR.setXYZW(q, r[0], r[1], r[2], 0), a.iCut.setXY(q, cut[0], cut[1]);
          set(a.iU, q, up), set(a.iS, q, L === M.limb[s] ? t.p : t.s), set(a.iL, q, low), set(a.iT, q, trim);
        }
      }
      if (head) {
        const j = bodyPart("head", M);
        if (j >= 0) set(a.headA, j, shirt), set(a.headB, j, trim), a.headK.setX(j, head);
      }
      if (head === 1 || head === 4) bodyPart("brim", M, trim);
      if (k.cage && head === 2) bodyPart("cage", M);
      if (k.gear && M.gear.on && kit.mesh[k.gear]) {
        const j = next(k.gear);
        if (j >= 0) kit.mesh[k.gear].setMatrixAt(j, M4.makeBasis(X.crossVectors(M.gear.dir, Z.copy(M.gear.face)).normalize(), M.gear.dir, Z).setPosition(M.gear.pos));
      }
    },
    /** A thing by itself (a bat on the ground): its grip's end at `pos`, along `dir`. */
    lay(kind, pos, dir) {
      const j = kit?.mesh[kind] ? next(kind) : -1;
      if (j < 0) return;
      X.set(dir.z, 0, -dir.x);
      if (X.lengthSq() < 1e-6) X.set(1, 0, 0);
      kit.mesh[kind].setMatrixAt(j, M4.makeBasis(X.normalize(), dir, Z.crossVectors(X, dir)).setPosition(pos));
    },
    end() {
      if (!kit) return;
      const up = (a, c) => (a.clearUpdateRanges(), a.addUpdateRange(0, c * a.itemSize), (a.needsUpdate = true));
      for (const [name, m] of Object.entries(kit.mesh)) {
        const c = name === "body" || name === "kit" ? n : Math.min(N[name] ?? 0, m.instanceMatrix.count);
        m.count = c;
        m.visible = c > 0;
        if (!c) continue;
        up(m.instanceMatrix, c);
        if (m.instanceColor) up(m.instanceColor, c);
      }
      const q = N.limbs ?? 0;
      kit.limbs.geometry.instanceCount = q;
      kit.limbs.visible = q > 0;
      if (n) for (const [k, a] of Object.entries(kit.attr)) up(a, k[0] === "i" && k.length < 5 ? q : n);
    },
    dispose() {
      scene.remove(root);
      root.traverse((o) => (o.geometry?.dispose(), o.isMesh && [o.material].flat().forEach((m) => m.dispose())));
    },
  };
  function bodyPart(name, M, color = null) {
    const i = next(name);
    if (i < 0) return -1;
    kit.mesh[name].setMatrixAt(i, M.body.m);
    if (color) kit.mesh[name].instanceColor.setXYZ(i, color.r, color.g, color.b);
    return i;
  }
}
