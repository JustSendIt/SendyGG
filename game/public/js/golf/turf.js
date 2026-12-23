// Send Golf's ground, sand and water (UNIVERSE.md §4 "Send Golf"), in the look every core game shares: real grass cut to
// each lie, its edges as crisp as a mower leaves them, stripes that turn light and dark as you walk round them, raked
// sand under a lip of turf, blades you can count at your feet, ponds that go from shallow to deep.
//
// The course is maths (course.js), so the lies are drawn from it once a hole into a small picture (paintLies: how short
// it's mown, the green, the sand, how tall the rough), and the shader reads that; the far holes carry the same four
// numbers on their corners.
//   const T = createTurf({ C, coarse });   T.mesh(x0, z0, x1, z1, step, dy)   T.hole(h, [z0, z1])   T.blades.at(x, z)
import * as THREE from "three";
import { CORRIDOR } from "./course.js";

/** A lie as the shader's four numbers: mown short, the putting green, sand, how tall the rough stands (0 … 1). */
export const LIE4 = {
  tee: [1, 0.12, 0, 0], fairway: [1, 0, 0, 0], fringe: [1, 0.3, 0, 0], green: [1, 1, 0, 0],
  first: [0, 0, 0, 0.3], rough: [0, 0, 0, 0.62], deep: [0, 0, 0, 1], ob: [0, 0, 0, 1], water: [0, 0, 0, 0.62], bunker: [0, 0, 1, 0],
};
/** The lies over a box as bytes (4 a point, row by row from (x0, z0)), `step` m apart. */
export function paintLies(C, x0, z0, x1, z1, step) {
  const w = Math.max(2, Math.round((x1 - x0) / step)), h = Math.max(2, Math.round((z1 - z0) / step)), data = new Uint8Array(w * h * 4);
  for (let j = 0, k = 0; j < h; j++)
    for (let i = 0; i < w; i++) for (const v of LIE4[C.lieAt(x0 + ((i + 0.5) / w) * (x1 - x0), z0 + ((j + 0.5) / h) * (z1 - z0))] ?? LIE4.deep) data[k++] = v * 255;
  return { data, w, h };
}

const loader = new THREE.TextureLoader();
function scan(id, kind) {
  const t = loader.load(`/img/arena/${id}_${kind}.jpg`);
  (t.wrapS = t.wrapT = THREE.RepeatWrapping), (t.anisotropy = 8);
  if (kind === "c") t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const lin = (hex) => `vec3(${new THREE.Color(hex).toArray().map((v) => v.toFixed(4)).join(",")})`;
const NOISE = `float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n21(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`;
/** The grass's own colour at a point, from its four numbers: the ground's shader and the blades share it, so they match. */
const GRASS = `
vec3 grassAt(vec4 lie, vec2 q) {
  float big = n21(q * 0.045) * 0.6 + n21(q * 0.16 + 9.0) * 0.4;
  vec3 mown = mix(${lin("#468a2e")}, ${lin("#569a38")}, big), green = mix(${lin("#4a9438")}, ${lin("#58a143")}, big);
  vec3 tall = mix(${lin("#3f7a2b")}, ${lin("#5c8234")}, smoothstep(0.25, 0.85, big)), wild = mix(${lin("#4a7230")}, ${lin("#8b8f48")}, smoothstep(0.35, 0.9, n21(q * 0.11 + 3.0)));
  vec3 long_ = mix(mix(mown, tall, smoothstep(0.1, 0.55, lie.a)), wild, smoothstep(0.7, 1.0, lie.a) * 0.75);
  return mix(mix(long_, mown, smoothstep(0.38, 0.62, lie.r)), green, smoothstep(0.55, 0.8, lie.g));
}`;

export function createTurf({ C, coarse = false }) {
  const none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  none.needsUpdate = true;
  const U = { uLie: { value: none }, uBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uDir: { value: new THREE.Vector2(0, 1) }, uG: { value: scan("Grass004", "c") }, uN: { value: scan("Grass004", "n") }, uT: { value: 0 } };
  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.9, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color("#bfe88a") });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aLie; varying vec4 vLie; varying vec3 vG;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLie = aLie; vG = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vLie; varying vec3 vG; uniform sampler2D uLie, uG, uN; uniform vec4 uBox; uniform vec2 uDir; float tNear, sand;\n${NOISE}\n${GRASS}`)
      .replace("#include <color_fragment>", `
      vec2 q = vG.xz, uv = (q - uBox.xy) / uBox.zw, r = mat2(0.8, 0.6, -0.6, 0.8) * q;
      float px = max(length(dFdx(q)), length(dFdy(q))); tNear = smoothstep(0.09, 0.006, px);
      vec3 one = texture2D(uG, q * 0.42).rgb, two = texture2D(uG, r * 0.31 + 0.37).rgb, mean = textureLod(uG, q, 12.0).rgb;
      vec3 blade = mix(one, two, smoothstep(0.35, 0.65, n21(q * 0.55))) / max(mean, vec3(0.02));
      // (the edge of a cut is the blades' own: it wanders by a few centimetres)
      vec2 stray = (vec2(n21(q * 7.0), n21(q * 7.0 + 31.0)) - 0.5) * 0.22 + (blade.xy - 1.0) * 0.05 * tNear;
      vec4 lie = uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 ? texture2D(uLie, uv + stray / uBox.zw) : vLie;
      float mown = smoothstep(0.38, 0.62, lie.r), green = smoothstep(0.55, 0.8, lie.g), tall = lie.a * (1.0 - mown);
      vec3 to = normalize(cameraPosition - vG), c = grassAt(lie, q);
      // the mower's stripes, up and down and across: laid away from you they shine, laid toward you they're dark
      vec2 along = uDir, across = vec2(-uDir.y, uDir.x), d1 = normalize(along + across), d2 = normalize(along - across);
      float wide = mix(5.2, 1.5, green), aa = clamp(px / wide * 6.0, 0.02, 1.0);
      float s1 = smoothstep(-aa, aa, sin(dot(q, vec2(-d1.y, d1.x)) / wide * 3.14159)) * 2.0 - 1.0, s2 = smoothstep(-aa, aa, sin(dot(q, vec2(-d2.y, d2.x)) / wide * 3.14159)) * 2.0 - 1.0;
      c *= 1.0 + mown * ((green > 0.5 ? 0.12 : 0.17) * (s1 * (0.35 + dot(to.xz, d1)) + s2 * (0.35 + dot(to.xz, d2)) * (1.0 - green)));
      // the blades, and the tufts and hollows of the longer cuts
      float tuft = n21(q * 2.6) * 0.6 + n21(q * 7.0 + 5.0) * 0.4;
      c *= mix(vec3(1.0), blade, mix(0.3, 0.85, tNear) * mix(1.0, 0.45, green));
      c *= mix(1.0, 0.62 + 0.66 * tuft, tall) * (0.93 + 0.14 * n21(q * 0.9));
      // sand: grains, the rake's lines, damp under the lip where the turf stands over it
      sand = smoothstep(0.46, 0.54, lie.b);
      float rake = sin((q.x * 0.8 + q.y * 0.6 + 0.5 * n21(q * 0.8)) * 46.0) * smoothstep(0.03, 0.006, px);
      vec3 s = mix(${lin("#dccb9f")}, ${lin("#efe3c2")}, n21(q * 0.7)) * (0.93 + 0.09 * n21(q * 60.0) * tNear + 0.05 * rake);
      s *= mix(0.55, 1.0, smoothstep(0.5, 0.86, lie.b));
      c *= mix(1.0, 0.72, smoothstep(0.12, 0.46, lie.b)); // (the lip's own shade)
      diffuseColor.rgb = mix(c, s, sand);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.97, sand);")
      .replace("#include <normal_fragment_maps>", `{
        vec2 s = mix(texture2D(uN, q * 0.42).xy, texture2D(uN, q * 0.31 + 0.37).xy, 0.5) * 2.0 - 1.0;
        vec3 w = vec3(-s.x, 0.0, s.y) * 0.75 * tNear * (1.0 - sand) * mix(1.0, 0.4, green) + vec3(0.8, 0.0, 0.6) * cos((q.x * 0.8 + q.y * 0.6 + 0.5 * n21(q * 0.8)) * 46.0) * 0.16 * sand * smoothstep(0.03, 0.006, px);
        w += vec3(n21(q * 2.6) - n21(q * 2.6 + vec2(0.35, 0.0)), 0.0, n21(q * 2.6) - n21(q * 2.6 + vec2(0.0, 0.35))) * 0.9 * tall;
        normal = normalize(normal + (viewMatrix * vec4(w, 0.0)).xyz); }`);
  };
  mat.customProgramCacheKey = () => "golfTurf1";

  /** A grid of the ground from (x0, z0) to (x1, z1), `step` m a cell, its lies on its corners. */
  function mesh(x0, z0, x1, z1, step, dy = 0) {
    const nx = Math.ceil((x1 - x0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1, n = nx * nz, pos = new Float32Array(n * 3), lie = new Uint8Array(n * 4);
    for (let j = 0, k = 0; j < nz; j++)
      for (let i = 0; i < nx; i++, k++) {
        const x = Math.min(x1, x0 + i * step), z = Math.min(z1, z0 + j * step);
        (pos[k * 3] = x), (pos[k * 3 + 1] = C.heightAt(x, z) + dy), (pos[k * 3 + 2] = z);
        (LIE4[C.lieAt(x, z)] ?? LIE4.deep).forEach((v, a) => (lie[k * 4 + a] = v * 255));
      }
    const idx = n > 65000 ? new Uint32Array((nx - 1) * (nz - 1) * 6) : new Uint16Array((nx - 1) * (nz - 1) * 6);
    for (let j = 0, k = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        idx.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], k), (k += 6);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aLie", new THREE.BufferAttribute(lie, 4, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }

  /** The hole being played: its lies in full, the stripes laid along it. */
  function hole(h, [z0, z1]) {
    const x0 = h.cx - CORRIDOR / 2, x1 = h.cx + CORRIDOR / 2, P = paintLies(C, x0, z0, x1, z1, coarse ? 0.4 : 0.25);
    const t = new THREE.DataTexture(P.data, P.w, P.h, THREE.RGBAFormat);
    (t.minFilter = THREE.LinearMipmapLinearFilter), (t.magFilter = THREE.LinearFilter), (t.generateMipmaps = true), (t.anisotropy = 8), (t.needsUpdate = true);
    if (U.uLie.value !== none) U.uLie.value.dispose();
    U.uLie.value = t;
    U.uBox.value.set(x0, z0, x1 - x0, z1 - z0);
    const s = h.segs[0];
    U.uDir.value.set(s.ux, s.uz).normalize();
  }

  // --- the short grass at your feet: single blades, each its own lean, the colour of the ground they stand in ----------
  const MOST = coarse ? 7000 : 26000, REACH = coarse ? 6 : 9;
  const bg = new THREE.InstancedBufferGeometry(), at = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4), how = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  bg.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.75, 0.5, 0, 0.75, 0.5, 0, 0, 1, 0], 3));
  bg.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  bg.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  bg.setAttribute("iAt", at), bg.setAttribute("iHow", how);
  bg.instanceCount = 0;
  const bm = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide });
  bm.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\nattribute vec4 iAt; attribute vec3 iHow; uniform float uT; varying vec3 vBl;\n${NOISE}\n${GRASS}`)
      .replace("#include <begin_vertex>", `
      float a = iAt.w, t = position.y; vec2 e = vec2(cos(a), sin(a));
      vec3 transformed = iAt.xyz + vec3(e.x, 0.0, e.y) * position.x * 0.0026 + vec3(-e.y, 0.0, e.x) * t * t * iHow.x * (0.35 + 0.5 * iHow.y + 0.12 * sin(uT * 1.7 + iAt.x * 0.8 + iAt.z)) + vec3(0.0, iHow.x * t, 0.0);
      vBl = grassAt(vec4(iHow.z, 0.0, 0.0, 0.3 * (1.0 - iHow.z)), iAt.xz) * (0.72 + 0.62 * t) * (0.82 + 0.4 * iHow.y);`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vBl;").replace("#include <color_fragment>", "diffuseColor.rgb = vBl;")
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
  };
  bm.customProgramCacheKey = () => "golfBlades1";
  const blades = new THREE.Mesh(bg, bm);
  (blades.frustumCulled = false), (blades.receiveShadow = true), (blades.name = "golf-blades");
  const TALL = { tee: 0.017, fairway: 0.021, fringe: 0.02, first: 0.05 };
  /** Grows them round (x, z), thick close in and thinning out; none on the green, the sand or in the water. */
  function grow(x, z) {
    let n = 0;
    for (let k = 0; k < MOST; k++) {
      const a = Math.random() * 6.2832, d = REACH * Math.random() ** 1.5, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, tall = TALL[C.lieAt(px, pz)];
      if (!tall) continue;
      const edge = 1 - Math.max(0, d / REACH - 0.6) * 2.2;
      at.setXYZW(n, px, C.heightAt(px, pz), pz, Math.random() * 6.2832);
      how.setXYZ(n, tall * (0.7 + 0.6 * Math.random()) * edge, Math.random(), tall < 0.04 ? 1 : 0);
      n++;
    }
    (bg.instanceCount = n), (at.needsUpdate = how.needsUpdate = true);
  }

  // --- the ponds ------------------------------------------------------------------------------------------------------
  /** A pond's or the sea's water: the sky in it, small waves crossing, dark in the middle, clear and foamed at the edge. */
  function water({ pond = true } = {}) {
    const m = new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.05, transparent: pond });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uT = U.uT;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec2 vR;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vR = uv * 2.0 - 1.0;").replace("#include <uv_pars_vertex>", "#include <uv_pars_vertex>");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform float uT; varying vec3 vW; varying vec2 vR;\n${NOISE}
        float wave(vec2 p) { return n21(p * 1.1 + uT * vec2(0.32, 0.21)) + 0.55 * n21(p * 2.7 - uT * vec2(0.4, 0.55)) + 0.3 * n21(p * 6.3 + uT * vec2(-0.7, 0.5)); }`)
        .replace("#include <color_fragment>", `
        float shore = ${pond ? "smoothstep(0.55, 1.0, length(vR))" : "0.0"}, lap = 0.02 * sin(uT * 1.1 + 6.0 * n21(vW.xz * 0.4));
        diffuseColor.rgb = mix(${lin(pond ? "#0f3a3a" : "#12486b")}, ${lin("#3d7f6a")}, shore * shore);
        ${pond ? "float foam = smoothstep(0.03, 0.0, abs(length(vR) - 0.965 - lap)) * (0.4 + 0.6 * n21(vW.xz * 5.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85), foam * 0.6); diffuseColor.a = mix(0.96, 0.45, smoothstep(0.8, 1.0, length(vR)));" : ""}`)
        .replace("#include <normal_fragment_maps>", `{
        float px = length(fwidth(vW.xz)), k = ${pond ? "0.055" : "0.12"} * smoothstep(${pond ? "0.8, 0.03" : "6.0, 0.05"}, px); vec2 p = vW.xz * ${pond ? "1.0" : "0.16"}; float w0 = wave(p);
        normal = normalize(normal + (viewMatrix * vec4(w0 - wave(p + vec2(0.12, 0.0)), 0.0, w0 - wave(p + vec2(0.0, 0.12)), 0.0)).xyz * k * 9.0); }`);
    };
    m.customProgramCacheKey = () => `golfWater1${pond}`;
    if (!pond) m.transparent = false;
    return m;
  }

  return { mat, mesh, hole, blades: { mesh: blades, at: grow }, water, tick: (dt) => (U.uT.value += dt) };
}
