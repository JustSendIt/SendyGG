// The ground's grass (UNIVERSE.md §4 "Plants and the wind"): clumps of curved blades over the Kingdom,
// the Valley and (sparse, rosy and dry) the Frontier, that sway in the calm breeze, lie over in the
// gusts (wind.js) and part round anyone walking through them, then spring back.
//
// Everything that moves is on the GPU:
// - The push field: a 256² half-float texture over 64 m round you, ping-ponged every frame. Each texel
//   is a little spring (its bend xz and its velocity xz) pulled toward where the nearby feet push it:
//   you and the players, NPCs and creatures near you (up to 8), running harder than walking, a rocket's
//   downdraft when you fly low, and an expanding ring when anyone lands. It pulls in fast (k 260, nearly
//   critical) and lets go softly (k 70, damping 0.28), so a blade whips back past upright and settles
//   in about a second and a half.
// - The blades: three instanced meshes (near, mid, far: 7 / 4 / 3 blades a clump, 3 / 2 / 1 segments a
//   blade), one draw call each. Each blade bends along a circular arc (its length kept) by the sum of the
//   breeze, the gusts and the push field at its clump's root; bent blades show a paler, silvery side.
// - Which clumps draw: the clumps live in 10 m cells; each frame the cells in reach and in view go into
//   the band their distance picks (all of a cell's clumps near, 55% mid, 30% far, fewer on a phone or a
//   low tier). The copy happens only when that set changes.
import { seeing } from "../vr/see.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rng } from "./layout.js";
import { biomeOf } from "./biomes.js";
import { PAL, withRim } from "./mats.js";
import { WIND_GLSL } from "./wind.js";

// --- the push field ------------------------------------------------------------------------------------------
const PUSHERS = 8, RINGS = 4;
const pushVert = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const pushFrag = /* glsl */ `
  precision highp float;
  uniform sampler2D uPrev;
  uniform vec2 uShift;
  uniform vec2 uCenter;
  uniform float uSize, uDt, uSoft, uReset;
  uniform vec4 uPA[${PUSHERS}]; // x, z, radius, strength
  uniform vec4 uPB[${PUSHERS}]; // the way it's going (xz), how much of the push goes that way, 0
  uniform vec4 uRing[${RINGS}]; // x, z, radius now, strength
  varying vec2 vUv;
  void main() {
    vec2 p = uCenter + (vUv - 0.5) * uSize;
    vec2 T = vec2(0.0);
    for (int i = 0; i < ${PUSHERS}; i++) {
      vec4 a = uPA[i];
      if (a.w <= 0.0) continue;
      vec2 d = p - a.xy;
      float dist = length(d);
      if (dist >= a.z) continue;
      float fall = smoothstep(a.z, a.z * 0.2, dist);
      vec2 rad = dist > 1e-3 ? d / dist : vec2(0.0);
      vec4 b = uPB[i];
      // away from the feet, and (under them, or in a runner's bow wave) the way they're going
      vec2 dir = rad * smoothstep(0.0, a.z * 0.35, dist) + b.xy * b.z;
      float dl = length(dir);
      T += (dl > 1.0 ? dir / dl : dir) * fall * a.w;
    }
    for (int i = 0; i < ${RINGS}; i++) {
      vec4 r = uRing[i];
      if (r.w <= 0.0) continue;
      vec2 d = p - r.xy;
      float dist = length(d);
      float w = exp(-pow((dist - r.z) / 0.6, 2.0)) + smoothstep(r.z, 0.0, dist) * 0.3;
      T += (dist > 1e-3 ? d / dist : vec2(0.0)) * w * r.w;
    }
    float tl = length(T);
    if (tl > 1.4) T *= 1.4 / tl;
    vec2 q = vUv + uShift;
    vec4 s = texture2D(uPrev, q);
    if (uReset > 0.5 || q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) s = vec4(0.0);
    vec2 x = s.xy, v = s.zw;
    bool pushing = dot(T, T) > dot(x, x);
    float k = pushing ? 260.0 : 70.0;
    float c = 2.0 * sqrt(k) * (pushing ? 0.85 : mix(1.0, 0.28, uSoft));
    float h = uDt * 0.5;
    for (int j = 0; j < 2; j++) {
      v += (k * (T - x) - c * v) * h;
      x += v * h;
    }
    vec2 e = min(vUv, 1.0 - vUv);
    float edge = smoothstep(0.0, 0.05, min(e.x, e.y));
    gl_FragColor = vec4(clamp(x * edge, -1.6, 1.6), clamp(v * edge, -40.0, 40.0));
  }`;

/**
 * The push field over `size` m round the player, `res`² texels. update(dt, center, pushers, rings) once a frame;
 * uniforms.uPush / uPushWin go into the plants' shaders.
 */
export function createPushField(renderer, { size = 64, res = 256 } = {}) {
  const opts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  const rt = [new THREE.WebGLRenderTarget(res, res, opts), new THREE.WebGLRenderTarget(res, res, opts)];
  for (const r of rt) r.texture.name = "plantsPush";
  const U = {
    uPrev: { value: rt[0].texture },
    uShift: { value: new THREE.Vector2() },
    uCenter: { value: new THREE.Vector2() },
    uSize: { value: size },
    uDt: { value: 1 / 60 },
    uSoft: { value: 1 },
    uReset: { value: 1 },
    uPA: { value: new Float32Array(4 * PUSHERS) },
    uPB: { value: new Float32Array(4 * PUSHERS) },
    uRing: { value: new Float32Array(4 * RINGS) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: pushVert, fragmentShader: pushFrag, depthTest: false, depthWrite: false });
  mat.name = "plantsPush";
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const texel = size / res;
  const center = new THREE.Vector2(1e9, 1e9);
  let cur = 0;
  // what the plants read: the field, and its window (centre x, z, 1 / size, on)
  const uniforms = { uPush: { value: rt[0].texture }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / size, 0) } };

  return {
    uniforms,
    size,
    /** Its shader asked for and not waited for: by the time it's drawn with, it's in. */
    warm() {
      const was = renderer.getRenderTarget();
      renderer.setRenderTarget(rt[0]);
      renderer.compile(scene, cam);
      renderer.setRenderTarget(was);
    },
    /**
     * dt (s); x, z: the player (the window's centre); pushers: [{ x, z, r, s, dx, dz, fwd }] (first 8 count);
     * rings: [{ x, z, r, s }] (first 4); soft: 1 springy, 0 under reduced motion.
     */
    update(dt, x, z, pushers, rings, soft = 1) {
      const cx = Math.round(x / texel) * texel, cz = Math.round(z / texel) * texel;
      const far = Math.abs(cx - center.x) > size || Math.abs(cz - center.y) > size;
      U.uShift.value.set(far ? 0 : (cx - center.x) / size, far ? 0 : (cz - center.y) / size);
      U.uReset.value = far ? 1 : 0;
      center.set(cx, cz);
      U.uCenter.value.copy(center);
      U.uDt.value = Math.min(0.05, Math.max(0.001, dt));
      U.uSoft.value = soft;
      const A = U.uPA.value, B = U.uPB.value, R = U.uRing.value;
      A.fill(0);
      B.fill(0);
      R.fill(0);
      for (let i = 0; i < Math.min(PUSHERS, pushers.length); i++) {
        const p = pushers[i];
        A[i * 4] = p.x;
        A[i * 4 + 1] = p.z;
        A[i * 4 + 2] = p.r;
        A[i * 4 + 3] = p.s;
        B[i * 4] = p.dx ?? 0;
        B[i * 4 + 1] = p.dz ?? 0;
        B[i * 4 + 2] = p.fwd ?? 0;
      }
      for (let i = 0; i < Math.min(RINGS, rings.length); i++) {
        const r = rings[i];
        R[i * 4] = r.x;
        R[i * 4 + 1] = r.z;
        R[i * 4 + 2] = r.r;
        R[i * 4 + 3] = r.s;
      }
      // read the last frame's field, write this one's
      const read = rt[cur], write = rt[1 - cur];
      U.uPrev.value = read.texture;
      const prevTarget = renderer.getRenderTarget();
      const prevAuto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(write);
      renderer.render(scene, cam);
      renderer.setRenderTarget(prevTarget);
      renderer.autoClear = prevAuto;
      cur = 1 - cur;
      uniforms.uPush.value = write.texture;
      uniforms.uPushWin.value.set(cx, cz, 1 / size, 1);
    },
    /** The field at (x, z): { x, z, vx, vz } (a synchronous read back: tests only). */
    read(rend, x, z) {
      const tex = uniforms.uPush.value === rt[0].texture ? rt[0] : rt[1]; // the one the plants read now
      const i = Math.floor(((x - center.x) / size + 0.5) * res), j = Math.floor(((z - center.y) / size + 0.5) * res);
      if (i < 0 || j < 0 || i >= res || j >= res) return null;
      const buf = new Uint16Array(4);
      rend.readRenderTargetPixels(tex, i, j, 1, 1, buf);
      const f = (h) => THREE.DataUtils.fromHalfFloat(h);
      return { x: f(buf[0]), z: f(buf[1]), vx: f(buf[2]), vz: f(buf[3]) };
    },
    dispose() {
      for (const r of rt) r.dispose();
      mat.dispose();
      quad.geometry.dispose();
    },
  };
}

// --- the blades ------------------------------------------------------------------------------------------------
/** The GLSL the plants share: the instance transform's helpers, the push field, the wind. */
export const PLANT_GLSL = /* glsl */ `
uniform sampler2D uPush;
uniform vec4 uPushWin;
${WIND_GLSL}
vec2 pushAt(vec2 p) {
  vec2 uv = (p - uPushWin.xy) * uPushWin.z + 0.5;
  return texture2D(uPush, clamp(uv, 0.0, 1.0)).xy * uPushWin.w;
}
`;

/**
 * A clump of `blades` curved blades, `segs` segments each (indexed, with up-leaning normals). Its colour attribute
 * carries how far up the blade a vertex is (0 root .. 1 tip, eased): the shader mixes the instance's root and tip
 * colours by it.
 */
export function clumpGeo(blades, segs, seed) {
  const rnd = rng(seed);
  const parts = [];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rnd() * 0.9;
    const off = b === 0 ? 0.02 : 0.05 + rnd() * 0.15;
    const bx = Math.cos(a) * off, bz = Math.sin(a) * off;
    const H = (b === 0 ? 0.5 : 0.26 + rnd() * 0.3) * (segs === 1 ? 1.05 : 1);
    const W = (0.06 + rnd() * 0.04) * (segs === 1 ? 1.6 : segs === 2 ? 1.25 : 1);
    const lean = 0.1 + rnd() * 0.3, curl = 0.4 + rnd() * 0.9; // outward lean (rad) and the blade's own droop (rad/m)
    const lx = Math.cos(a), lz = Math.sin(a);
    const face = a + (rnd() - 0.5) * 1.2; // the blade's flat side turns a little off the lean
    const sx = -Math.sin(face), sz = Math.cos(face); // across the blade
    const pos = [], nor = [], col = [], idx = [];
    let px = bx, py = 0, pz = bz;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      if (i > 0) {
        // step along the curve: the blade's angle from upright grows along it
        const th = lean + curl * H * (u - 0.5 / segs);
        const step = H / segs;
        px += lx * Math.sin(th) * step;
        pz += lz * Math.sin(th) * step;
        py += Math.cos(th) * step;
      }
      const w = W * (1 - Math.pow(u, 1.6)) * 0.5;
      const g = Math.pow(u, 0.8) * (0.85 + 0.15 * (H / 0.7));
      const ny = 0.86, nl = 0.5;
      if (i === segs) {
        pos.push(px, py, pz);
        nor.push(lx * nl, ny, lz * nl);
        col.push(g, g, g);
      } else {
        for (const side of [-1, 1]) {
          pos.push(px + sx * w * side, py, pz + sz * w * side);
          nor.push(lx * nl + sx * side * 0.3, ny, lz * nl + sz * side * 0.3);
          col.push(g, g, g);
        }
      }
    }
    for (let i = 0; i < segs; i++) {
      const v = i * 2;
      if (i === segs - 1) idx.push(v, v + 1, v + 2);
      else idx.push(v, v + 1, v + 3, v, v + 3, v + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const n = new THREE.Float32BufferAttribute(nor, 3);
    for (let i = 0; i < n.count; i++) {
      const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
      n.setXYZ(i, n.getX(i) / l, n.getY(i) / l, n.getZ(i) / l);
    }
    g.setAttribute("normal", n);
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    parts.push(g);
  }
  return mergeGeometries(parts, false);
}

/** The grass's material: the toy finish with soft (never flipped) normals, bent in the vertex shader, tips aglow at night. */
export function grassMaterial(shared) {
  const m = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }), PAL.acid, 0.14, 2.5);
  m.name = "PlantGrass";
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    base(shader, r);
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 aInst;\nattribute vec3 aTint;\nattribute vec3 aTipC;\nvarying float vTip;\nvarying float vBend;\n${PLANT_GLSL}`)
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = mix(aTint, aTipC, vColor.r);")
      .replace(
        "#include <beginnormal_vertex>",
        `float gcy = cos(aInst.z), gsy = sin(aInst.z);
        vec3 objectNormal = vec3(gcy * normal.x + gsy * normal.z, normal.y, -gsy * normal.x + gcy * normal.z);`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 glp = position * aInst.w;
        vec3 transformed = vec3(gcy * glp.x + gsy * glp.z, glp.y, -gsy * glp.x + gcy * glp.z) + vec3(aInst.x, 0.0, aInst.y);
        vec2 groot = aInst.xy;
        vec2 gb = windAt(groot) + pushAt(groot) * 1.25;
        // in a gust each blade shivers on its own
        float gown = dot(position.xz, vec2(41.0, 29.0)) + groot.x * 1.3 + groot.y * 0.7;
        gb += vec2(-uBreeze.y, uBreeze.x) * min(uBreeze.w, 1.0) * 0.1 * sin(uWT * 11.0 + gown);
        float gly = max(glp.y, 0.0);
        float gm = length(gb);
        float gk = min(gm * 2.8, 4.2);
        vec2 gdir = gm > 1e-4 ? gb / gm : vec2(1.0, 0.0);
        float ga = min(gk * gly, 1.5);
        float grest = gk > 1e-3 ? max(gly - ga / gk, 0.0) : 0.0;
        float gox = gk > 1e-3 ? (1.0 - cos(ga)) / gk + grest * sin(ga) : 0.0;
        float goy = gk > 1e-3 ? sin(ga) / gk + grest * cos(ga) : gly;
        transformed.xz += gdir * gox;
        transformed.y = goy;
        vTip = clamp(gly / 0.75, 0.0, 1.0);
        vBend = clamp(gm - 0.14, 0.0, 1.2);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTipGlow;\nvarying float vTip;\nvarying float vBend;")
      // bent grass shows its paler, silvery side: a gust rolls over as a bright band, and your path shows for a moment
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float gsh = min(vBend, 1.0) * (0.3 + 0.7 * vTip);
        vec3 gpale = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * 1.3 + vec3(0.05, 0.07, 0.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, gpale, gsh * 0.6) * (1.0 + gsh * 0.25);`,
      )
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);\nnonPerturbedNormal = normal;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * (vTip * vTip * vTip) * uTipGlow;");
  };
  m.customProgramCacheKey = () => "sendPlantGrass1";
  return m;
}

// --- the meadow: where the clumps grow, and which draw ---------------------------------------------------------------
export const GRASS_LOOK = {
  kingdom: { density: 3.2, root: "#3f9a3c", tip: "#a8ec6c", scale: [0.65, 1.15] },
  valley: { density: 3.2, root: "#58a838", tip: "#c4f268", scale: [0.65, 1.2] },
  frontier: { density: 0.3, root: "#c27e6a", tip: "#ffdcc0", scale: [0.6, 1.0] },
};
const CELL = 10;
const F = 10; // floats a clump: x, z, yaw, scale, root rgb, tip rgb
const BANDS = [
  { name: "near", blades: 7, segs: 3, keep: 1, cap: 20000 },
  { name: "mid", blades: 4, segs: 2, keep: 0.55, cap: 20000 },
  { name: "far", blades: 3, segs: 1, keep: 0.3, cap: 20000 },
];

/**
 * The grass of every island: plant(r, grow, seed) per region (grow: flora.js's mask of where plants may grow),
 * then build(root, shared). update(camera, range, tier, phone) every frame picks what draws.
 */
export function createMeadow() {
  const list = []; // the sealed cells: { x, z, n, inst, root, tip } (their clumps shuffled)
  let built = null;
  const noise = (x, z, s) => Math.sin(x * 0.043 + s) * Math.sin(z * 0.051 - s * 1.3) + 0.5 * Math.sin((x + z) * 0.11 + s * 2.1);
  const cr = new THREE.Color(), ct = new THREE.Color();

  /**
   * Plants region r's grass from its grower's mask (flora.js), rows j0..j1 of it: every mask cell where grass may grow
   * gets its share of clumps, jittered on a sub-grid; a cell that is clear all over takes them unchecked, an edge cell
   * checks each. (The same clumps whichever rows go together: each mask cell draws from its own seed.)
   */
  function plant(r, grow, seed, j0 = 0, j1 = grow.h) {
    for (const steps = planting(r, grow, seed, j0, j1); ; ) {
      const row = steps.next();
      if (row.done) return row.value;
    }
  }
  /** The same a row at a time (yields between them). */
  function* planting(r, grow, seed, j0 = 0, j1 = grow.h) {
    const look = GRASS_LOOK[r] ?? biomeOf(r)?.grass; // (a Crystal Palace district's: biomes.js)
    if (!look) return 0;
    const { b, R, w, h, mask, solid, ok } = grow;
    const sub = Math.max(1, Math.round(R * Math.sqrt(look.density)));
    const st = R / sub;
    const cr = new THREE.Color(look.root), ct = new THREE.Color(look.tip);
    const cells = new Map(); // cell key → { x, z, list }
    let n = 0;
    for (let j = j0; j < Math.min(h, j1); j++) {
      for (let i = 0; i < w; i++) {
        const k = j * w + i, m = mask[k];
        if (!m) continue;
        const rnd = rng((seed ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0);
        const clear = m === 2 && !solid.has(k);
        for (let sj = 0; sj < sub; sj++)
          for (let si = 0; si < sub; si++) {
            const px = b.x0 + i * R + (si + 0.08 + rnd() * 0.84) * st, pz = b.z0 + j * R + (sj + 0.08 + rnd() * 0.84) * st;
            const yaw = rnd() * Math.PI * 2, j1 = rnd(), j2 = rnd();
            if (!clear && !ok(px, pz)) continue;
            // patches: taller, lusher grass in some, shorter and sun-yellowed in others
            const p = noise(px, pz, seed % 97) / 1.5;
            const sc = look.scale[0] + (look.scale[1] - look.scale[0]) * Math.min(1, Math.max(0, 0.5 + 0.45 * p + (j1 - 0.5) * 0.5));
            const lum = 0.9 + 0.14 * p + (j2 - 0.5) * 0.12;
            const warm = Math.max(0, -p) * 0.1;
            const ci = Math.floor(px / CELL), ck = Math.floor(pz / CELL), key = ci * 65536 + ck;
            let c = cells.get(key);
            if (!c) cells.set(key, (c = { x: (ci + 0.5) * CELL, z: (ck + 0.5) * CELL, list: [] }));
            c.list.push(px, pz, yaw, sc, cr.r * lum, cr.g * lum, cr.b * lum, ct.r * lum * (1 + warm), ct.g * lum * (1 + warm * 0.3), ct.b * lum * (1 - warm * 1.5));
            n++;
          }
      }
      yield;
    }
    seal(cells);
    return n;
  }
  /**
   * Grass set down by hand (a World Kit world's grass patches: flora.js `placed`): a clump at each [x, z] point, in
   * `look`'s colours (a region's grass look), sealed into cells as plant() does.
   */
  function plantAt(points, look) {
    if (!look || !points.length) return 0;
    cr.set(look.root);
    ct.set(look.tip);
    const cells = new Map();
    for (const [px, pz, rv] of points) {
      const r = rv ?? 0.5;
      const sc = look.scale[0] + (look.scale[1] - look.scale[0]) * r;
      const lum = 0.92 + 0.12 * r;
      const ci = Math.floor(px / CELL), ck = Math.floor(pz / CELL), key = ci * 65536 + ck;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { x: (ci + 0.5) * CELL, z: (ck + 0.5) * CELL, list: [] }));
      c.list.push(px, pz, r * Math.PI * 2 * 7, sc, cr.r * lum, cr.g * lum, cr.b * lum, ct.r * lum, ct.g * lum, ct.b * lum);
    }
    seal(cells);
    return points.length;
  }
  /** Seals planted cells: each one's clumps shuffled, so its first n are an even thinning of it. */
  function seal(cells) {
    for (const c of cells.values()) {
      const L = c.list, k = L.length / F;
      const rnd = rng(Math.imul(c.x | 0, 73856093) ^ Math.imul(c.z | 0, 19349663));
      for (let i = k - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        for (let f = 0; f < F; f++) [L[i * F + f], L[j * F + f]] = [L[j * F + f], L[i * F + f]];
      }
      c.n = k;
      c.inst = new Float32Array(k * 4);
      c.root = new Float32Array(k * 3);
      c.tip = new Float32Array(k * 3);
      for (let i = 0; i < k; i++) {
        for (let f = 0; f < 4; f++) c.inst[i * 4 + f] = L[i * F + f];
        for (let f = 0; f < 3; f++) (c.root[i * 3 + f] = L[i * F + 4 + f]), (c.tip[i * 3 + f] = L[i * F + 7 + f]);
      }
      c.list = null;
      cut(c);
      list.push(c);
    }
  }

  // --- mowing: clumps taken out from under things set down later (a quirk's stage, a tower) ----------------------------
  const mown = []; // [x, z, r]: applied to the cells planted so far and to every cell planted after
  /** Takes out of cell c the clumps within the mown circles; true if any went. */
  function cut(c) {
    let w = 0;
    for (let i = 0; i < c.n; i++) {
      const x = c.inst[i * 4], z = c.inst[i * 4 + 1];
      let gone = false;
      for (const m of mown) if ((m[0] - x) ** 2 + (m[1] - z) ** 2 < m[2] * m[2]) (gone = true);
      if (gone) continue;
      if (w !== i) {
        c.inst.copyWithin(w * 4, i * 4, i * 4 + 4);
        c.root.copyWithin(w * 3, i * 3, i * 3 + 3);
        c.tip.copyWithin(w * 3, i * 3, i * 3 + 3);
      }
      w++;
    }
    const cutAny = w !== c.n;
    c.n = w;
    return cutAny;
  }
  /** Mows circles [{ x, z, r }]: no grass there from now on. */
  function mow(spots) {
    const add = spots.map((s) => [s.x, s.z, s.r]);
    mown.push(...add);
    let any = false;
    for (const c of list) if (add.some((m) => Math.abs(m[0] - c.x) < CELL / 2 + m[2] && Math.abs(m[1] - c.z) < CELL / 2 + m[2]) && cut(c)) any = true;
    if (any) for (const m of built?.meshes ?? []) m.drawn = -1; // copy the bands in again
    return any;
  }

  /** The meshes (one per band) under root, sharing the wind and push uniforms in `shared` (plant() fills them in later). */
  function build(root, shared) {
    const mat = grassMaterial(shared);
    const meshes = BANDS.map((b, i) => {
      const src = clumpGeo(b.blades, b.segs, 4242 + i);
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = src.index;
      for (const k of ["position", "normal", "color"]) geo.setAttribute(k, src.attributes[k]);
      const att = (n) => new THREE.InstancedBufferAttribute(new Float32Array(b.cap * n), n).setUsage(THREE.DynamicDrawUsage);
      const inst = att(4), root3 = att(3), tip3 = att(3);
      geo.setAttribute("aInst", inst);
      geo.setAttribute("aTint", root3);
      geo.setAttribute("aTipC", tip3);
      geo.instanceCount = 0;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `grass-${b.name}`;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      root.add(mesh); // visible with no instances until the first update: renderer.compile() builds its program up front
      return { mesh, geo, inst, root3, tip3, atts: [[inst, 4], [root3, 3], [tip3, 3]], band: b, tris: src.index.count / 3, pick: new Int32Array(4096), take: new Int32Array(4096), k: 0, fill: 0, hash: -1, drawn: -1 };
    });
    built = { meshes, mat };
    return built;
  }

  // --- which cells draw, each frame (allocates nothing) ------------------------------------------------------------
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const out = { clumps: 0, triangles: 0, cells: 0, near: 0, mid: 0, far: 0 };
  /** Fills the bands from the cells in reach (range m) and in view. Returns { clumps, triangles, cells } drawn. */
  function update(camera, range, tier, phone) {
    if (!built) return out;
    camera = seeing(camera);
    camera.updateMatrixWorld();
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    // fewer clumps on lower tiers and phones: a little fewer close by (the lawn under you stays a lawn), more further out
    const thin = (tier >= 3 ? 1 : tier === 2 ? 0.75 : 0.5) * (phone ? 0.7 : 1);
    const thinNear = (tier >= 3 ? 1 : tier === 2 ? 0.88 : 0.7) * (phone ? 0.85 : 1);
    const nearR = tier >= 3 ? 24 : tier === 2 ? 16 : 9;
    const midR = tier >= 3 ? 48 : tier === 2 ? 34 : 22;
    const cx = camera.position.x, cz = camera.position.z, up = Math.max(0, camera.position.y - 30);
    const M = built.meshes;
    for (const m of M) (m.k = 0), (m.fill = 0), (m.hash = 0x811c9dc5);
    out.cells = 0;
    const L = list;
    for (let ci = 0; ci < L.length; ci++) {
      const c = L[ci];
      const dx = c.x - cx, dz = c.z - cz;
      const d = Math.sqrt(dx * dx + dz * dz + up * up * 0.5);
      if (d > range + 8) continue;
      sphere.center.set(c.x, 0.4, c.z);
      sphere.radius = CELL * 0.75 + 1.5;
      if (!frustum.intersectsSphere(sphere)) continue;
      const bi = d < nearR ? 0 : d < midR ? 1 : 2;
      const m = M[bi];
      // the far band thins out toward the edge of reach
      const edge = bi === 2 ? Math.max(0, Math.min(1, (range + 8 - d) / 22)) : 1;
      const n = Math.min(c.n, Math.ceil(c.n * m.band.keep * (bi ? thin : thinNear) * edge), m.band.cap - m.fill);
      if (n <= 0 || m.k >= m.pick.length) continue;
      m.pick[m.k] = ci;
      m.take[m.k] = n;
      m.k++;
      m.fill += n;
      m.hash = Math.imul(m.hash ^ (ci * 4099 + n), 16777619);
      out.cells++;
    }
    out.clumps = out.triangles = 0;
    out.near = M[0].fill;
    out.mid = M[1].fill;
    out.far = M[2].fill;
    for (const m of M) {
      out.clumps += m.fill;
      out.triangles += m.fill * m.tris;
      m.mesh.visible = m.fill > 0;
      m.geo.instanceCount = m.fill;
      if (m.hash === m.drawn) continue;
      // the set changed: copy the cells' clumps in and upload just that much
      m.drawn = m.hash;
      let at = 0;
      for (let i = 0; i < m.k; i++) {
        const c = L[m.pick[i]], n = m.take[i];
        m.inst.array.set(c.inst.subarray(0, n * 4), at * 4);
        m.root3.array.set(c.root.subarray(0, n * 3), at * 3);
        m.tip3.array.set(c.tip.subarray(0, n * 3), at * 3);
        at += n;
      }
      for (const [a, w] of m.atts) {
        a.clearUpdateRanges();
        if (!at) continue;
        a.addUpdateRange(0, at * w);
        a.needsUpdate = true;
      }
    }
    return out;
  }

  return {
    plant,
    planting,
    plantAt,
    build,
    update,
    mow,
    get cells() {
      return list.length;
    },
    /** Clumps planted in all. */
    get total() {
      let n = 0;
      for (const c of list) n += c.n;
      return n;
    },
    get meshes() {
      return built?.meshes ?? [];
    },
    /** How many clumps grow within r of (x, z) (tests). */
    clumpsWithin(x, z, r) {
      let n = 0;
      for (const c of list) {
        if (Math.abs(c.x - x) > CELL / 2 + r || Math.abs(c.z - z) > CELL / 2 + r) continue;
        for (let i = 0; i < c.n; i++) if ((c.inst[i * 4] - x) ** 2 + (c.inst[i * 4 + 1] - z) ** 2 < r * r) n++;
      }
      return n;
    },
    /** The cells over (x, z) (tests): { x, z, n, band, drawn } each. */
    cellsAt(x, z) {
      const out = [];
      list.forEach((c, ci) => {
        if (Math.abs(c.x - x) > CELL / 2 || Math.abs(c.z - z) > CELL / 2) return;
        let band = -1, drawn = 0;
        built?.meshes.forEach((m, bi) => {
          for (let i = 0; i < m.k; i++) if (m.pick[i] === ci) (band = bi), (drawn = m.take[i]);
        });
        out.push({ x: c.x, z: c.z, n: c.n, band, drawn });
      });
      return out;
    },
  };
}
