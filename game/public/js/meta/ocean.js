// The sea between the islands (UNIVERSE.md §4, "The sea"): a night ocean whose surface rides Gerstner waves
// in its vertex shader (the same waves the CPU reads, so a swimmer bobs on the very crest you see), with a
// tiling normal map for the small chop, the sky's own reflection (a cube map of whatever is far away, caught
// every few seconds, so the sun, mountains and stars above are what the water mirrors), fresnel, light through
// the crests, foam lapping at the island rock (from a baked shore-distance map) and on ripple rings, and a
// horizon that melts into the sky with no seam. Under it: a sandy seabed where the old neon grid still glows,
// caustics, light shafts, drifting motes, bubbles, the surface's underside with Snell's window, and an
// underwater fog. The quality ladder (engine.js) trims it: tier 3 a 200² grid and six waves, tier 2 a 120²
// grid and five, tier 1 a flat sea (the waves ease out, for the swimmer too) and the cheapest shading.
//
// It also owns swimming (swim.js), the sea life and the talking sea NPCs' moves (sealife.js), the breath
// meter, and the splash, stroke, bubble and gasp sounds. Past the islands' shelf the floor drops away to the deep
// (sea/deep.js: about 118 m down, the light and the fog going with depth), where the 19 creatures of sea/creatures.js
// live in their own depth bands, a swimmer's scuba gear goes on by itself (sea/scuba.js), and dolphins come to help a
// swimmer who's gone far out (sea/dolphins.js, sea/hud.js). Near the shores lily pads float, paths of them between
// islands, with frogs on them (sea/lilies.js).
//
//   const ocean = await inSteps(oceanInSteps({ scene, eng, layout, colliders, player, avatar, bus, controls, camera, cam, layer, labels, interact, entities, bumps }));
//   ocean.surfaceAt(x, z); ocean.update(dt, t, reduced) (every frame, after the camera)
import * as THREE from "three";
import { P, save } from "../state.js";
import { toast } from "../ui.js";
import * as Sky from "./sky.js";
import { Chip } from "./sounds.js";
import { sealifeInSteps } from "./sealife.js";
import { createSwim, SWIM } from "./swim.js";
import { deepSteps, scubaNext } from "./sea/deep.js";
import { createScuba } from "./sea/scuba.js";
import { createCreatures } from "./sea/creatures.js";
import { createReefs } from "./sea/reefs.js";
import { createTorch } from "./sea/torch.js";
import { SEE, standalone } from "../vr/see.js";
import { patienceOf } from "../engine/patient.js";
import { createWrecks } from "./sea/wrecks.js";
import { createLilies } from "./sea/lilies.js";
import { createDolphinHelp, skiGap } from "./sea/dolphins.js";
import { createDolphinHud } from "./sea/hud.js";
import { WATER_Y, SEABED_Y, WAVES, waveHeight, seabedAt, rockLevel } from "./waves.js";
import { BEACH } from "./terrain.js";
import { BREAKER, SHORE_GLSL, breaker } from "./sea/shorebreak.js";

export { WATER_Y, SEABED_Y, WAVES, waveHeight, seabedAt, rockLevel };

const TIER = {
  3: { n: 200, a: 60, waves: 6, ripples: 8, detail: 1, env: 3, envSize: 128, rays: 14, snow: 320 },
  2: { n: 120, a: 48, waves: 5, ripples: 6, detail: 0.8, env: 8, envSize: 64, rays: 8, snow: 160 },
  1: { n: 24, a: 300, waves: 1, ripples: 4, detail: 0.6, env: 30, envSize: 64, rays: 4, snow: 80 },
};
const SEA_R = 2300; // the water reaches this far round the camera (the far plane is 2400)
// this file's own copy on purpose: a shared one loads slower (js/helpers.js says why)
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** (a step at a time: engine/breath.js inSteps(); nothing of it is drawn before all of it is there) */
export function* oceanInSteps({ scene, eng, layout, colliders, player, avatar, bus, controls, camera, cam, layer, labels, interact, entities, bumps = null }) {
  const renderer = eng.renderer;
  const group = new THREE.Group();
  group.name = "ocean";
  group.visible = false;
  scene.add(group);
  const T = { value: 0 }; // the sea's clock (waves, ripples, caustics share it)
  let ampK = 1; // the waves' strength (eases to 0 on tier 1, for the swimmer too)
  let nWaves = TIER[eng.tier]?.waves ?? 6;

  // --- the islands' field: one bilinear lookup per region, the smallest wins ----------------------------------
  const regs = layout.regionIds;
  const fieldMin = (x, z) => {
    let f = 99;
    for (let i = 0; i < regs.length; i++) {
      const v = layout.field(regs[i], x, z);
      if (v < f) f = v;
    }
    return f;
  };
  const rocks = []; // extra solid rock (reef stacks): { x, z, r, y0, y1 }
  /** Is (x, y, z) inside the islands' rock (or a reef stack), with a body `pad` m round it? */
  function rockAt(x, y, z, pad = 0) {
    const lv = rockLevel(y);
    if (lv !== null && fieldMin(x, z) < lv + pad) return true;
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      if (y > r.y0 - pad && y < r.y1 + pad && (x - r.x) ** 2 + (z - r.z) ** 2 < (r.r + pad) ** 2) return true;
    }
    return false;
  }
  let extraH = null; // the surf's own height near its breaks (surf/index.js: api.extraHeight)
  // the shore break all round Sendy Beach (sea/shorebreak.js), as the open sea's shader draws it (not where a surf
  // break's own surf is: surf/index.js says where, api.breakerOff)
  let breakerOff = null;
  const RC = layout.center ?? [(layout.bounds[0] + layout.bounds[2]) / 2, (layout.bounds[1] + layout.bounds[3]) / 2]; // the ring's center (Sendy Universe: the world's)
  const SBK = {};
  const breakerHeight = (x, z) => {
    const dx = x - RC[0], dz = z - RC[1], s = BEACH.r - Math.hypot(dx, dz);
    if (s > BREAKER.start || s < -BREAKER.sand || breakerOff?.(x, z)) return 0;
    return breaker(Math.atan2(dz, dx), s, T.value, SBK).h;
  };
  const surfaceAt = (x, z) => waveHeight(x, z, T.value, nWaves, ampK) + (extraH ? extraH(x, z) : 0) + breakerHeight(x, z);
  // the deep: how far every spot is from the islands, and the floor that drops away past their shelf (sea/deep.js);
  // bedAt is the sea floor everywhere (swimming, the sea life, the seabed's mesh)
  const [dx0, dz0, dx1, dz1] = layout.bounds;
  const deep = yield* deepSteps([dx0 - 420, dz0 - 420, dx1 + 420, dz1 + 420], (x, z) => fieldMin(x, z) < 0, RC);
  const bedAt = deep.bedAt;

  // the shore map: the islands' field baked at 2 m a texel over the world (foam on the rock, shallow colour)
  const [bx0, bz0, bx1, bz1] = layout.bounds;
  const SB = { x0: bx0 - 48, z0: bz0 - 48, res: 2 };
  SB.w = Math.ceil((bx1 + 48 - SB.x0) / SB.res);
  SB.h = Math.ceil((bz1 + 48 - SB.z0) / SB.res);
  const shoreData = new Uint8Array(SB.w * SB.h);
  for (let j = 0; j < SB.h; j++) {
    if (j % 64 === 0) yield;
    for (let i = 0; i < SB.w; i++) {
      const f = fieldMin(SB.x0 + (i + 0.5) * SB.res, SB.z0 + (j + 0.5) * SB.res);
      shoreData[j * SB.w + i] = Math.round(Math.max(0, Math.min(1, (f + 6) / 36)) * 255);
    }
  }
  const shoreTex = new THREE.DataTexture(shoreData, SB.w, SB.h, THREE.RedFormat, THREE.UnsignedByteType);
  shoreTex.unpackAlignment = 1;
  shoreTex.magFilter = shoreTex.minFilter = THREE.LinearFilter;
  shoreTex.needsUpdate = true;
  const shoreAt = (x, z) => {
    const i = Math.floor((x - SB.x0) / SB.res), j = Math.floor((z - SB.z0) / SB.res);
    if (i < 0 || j < 0 || i >= SB.w || j >= SB.h) return 30;
    return (shoreData[j * SB.w + i] / 255) * 36 - 6;
  };

  // --- the small chop: a tiling normal map of summed sines (RG the slopes, A a foam noise) ------------------------
  const normTex = yield* (function* () {
    const N = 256, data = new Uint8Array(N * N * 4);
    const rnd = (() => {
      let a = 9127;
      return () => ((a = (a * 16807) % 2147483647) / 2147483647);
    })();
    const sines = [];
    for (let i = 0; i < 28; i++) {
      let kx, kz;
      do {
        kx = Math.round((rnd() * 2 - 1) * 9);
        kz = Math.round((rnd() * 2 - 1) * 9);
      } while (!kx && !kz);
      const k = Math.hypot(kx, kz);
      sines.push({ kx, kz, a: 1 / Math.pow(k, 1.3), ph: rnd() * Math.PI * 2 });
    }
    const fx = new Float32Array(N * N), fz = new Float32Array(N * N);
    let mx = 0;
    for (let j = 0; j < N; j++) {
      if (j % 64 === 0) yield;
      for (let i = 0; i < N; i++) {
        const u = (i / N) * Math.PI * 2, v = (j / N) * Math.PI * 2;
        let dx = 0, dz = 0;
        for (const s of sines) {
          const c = Math.cos(s.kx * u + s.kz * v + s.ph) * s.a;
          dx += c * s.kx;
          dz += c * s.kz;
        }
        fx[j * N + i] = -dx;
        fz[j * N + i] = -dz;
        mx = Math.max(mx, Math.abs(dx), Math.abs(dz));
      }
    }
    yield;
    // a tiling value noise for the foam's breakup
    const G = 16, grid = new Float32Array(G * G).map(() => rnd());
    const vn = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), tx = x - i, ty = y - j, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const g = (a, b) => grid[((b % G) + G) % G * G + (((a % G) + G) % G)];
      return (g(i, j) * (1 - sx) + g(i + 1, j) * sx) * (1 - sy) + (g(i, j + 1) * (1 - sx) + g(i + 1, j + 1) * sx) * sy;
    };
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        data[k * 4] = Math.round((fx[k] / mx) * 127 + 128);
        data[k * 4 + 1] = Math.round((fz[k] / mx) * 127 + 128);
        data[k * 4 + 2] = 255;
        const n = vn((i / N) * G, (j / N) * G) * 0.65 + vn((i / N) * G * 2 + 3.1, (j / N) * G * 2 + 7.7) * 0.35;
        data[k * 4 + 3] = Math.round(n * 255);
      }
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  })();

  // --- the sky in the water: a cube map of what's far away (over 200 m), caught every few seconds -------------------
  const envRT = new THREE.WebGLCubeRenderTarget(TIER[eng.tier]?.envSize ?? 128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const cubeCam = new THREE.CubeCamera(200, 3000, envRT);
  let envT = 0, envY = 0, envAgo = 0, side = 5, rush = 6; // rush: so many sides more in the next pictures, one in each
  const hideForEnv = [];
  // the sky's dome follows the camera (daynight.js); for the catch it sits round the cube camera instead, so the cube
  // holds the sky in every direction just as the camera sees it, wherever the camera is (high up too: the far sea
  // melts into that, below)
  let skyDome = null;
  const domeAt = new THREE.Vector3();
  // and the sky alone (the dome by itself, 32² a face): what the far sea melts into, with nothing of the islands, the
  // mountains or the rock under the water that the cube above catches near its horizon
  const skyRT = new THREE.WebGLCubeRenderTarget(32, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const skyCam = new THREE.CubeCamera(1, 2000, skyRT);
  const skyOnly = new THREE.Scene();
  skyOnly.add(skyCam);
  /** One of the six sides at a time: no picture has the far world drawn six times on top of it. */
  function catchSide() {
    const was = renderer.getRenderTarget(), t = envRT.texture;
    cubeCam.updateMatrixWorld();
    t.generateMipmaps = side === 5;
    renderer.setRenderTarget(envRT, side);
    renderer.render(scene, cubeCam.children[side]);
    renderer.setRenderTarget(was);
    t.generateMipmaps = true;
  }
  function captureSky() {
    for (const o of hideForEnv) o.visible = false;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    cubeCam.position.set(camera.position.x, WATER_Y + 2, camera.position.z);
    if (!skyDome?.parent) skyDome = scene.getObjectByName("sky-day") ?? null;
    if (skyDome) domeAt.copy(skyDome.position), skyDome.position.copy(cubeCam.position), skyDome.updateMatrixWorld();
    // (a headset with a chip of its own: its water holds the sky alone. The far islands would be some 60 shaders more, and
    // 150 draw calls and close to a million triangles in one frame, twice a second)
    const alone = SEE.on && standalone() && skyDome;
    side = (side + 1) % 6;
    try {
      if (!alone) patienceOf(renderer).picture(catchSide, { aside: true });
    } catch {}
    if (skyDome && (alone || side === 0)) {
      // the dome on its own, round the origin of a scene of its own for a moment
      const home = skyDome.parent;
      skyOnly.add(skyDome);
      skyDome.position.set(0, 0, 0);
      skyDome.updateMatrixWorld();
      try {
        skyCam.update(renderer, skyOnly);
        if (alone) cubeCam.position.set(0, 0, 0), cubeCam.update(renderer, skyOnly);
      } catch {}
      home.add(skyDome);
      U.uSkyOn.value = 1;
    }
    if (skyDome) skyDome.position.copy(domeAt), skyDome.updateMatrixWorld();
    renderer.shadowMap.autoUpdate = auto;
    for (const o of hideForEnv) o.visible = true;
  }

  // --- the water ------------------------------------------------------------------------------------------
  const sun = (Sky.SUN_DIR ?? new THREE.Vector3(-0.4, 0.075, -0.9)).clone().normalize();
  const SUN_COL = new THREE.Color("#ffd2a8");
  const U = {
    uTime: T,
    uAmp: { value: 1 },
    uCam: { value: new THREE.Vector3() },
    uFade: { value: new THREE.Vector2(110, 250) },
    uDir: { value: WAVES.map((W) => new THREE.Vector2(W.dx, W.dz)) },
    uWave: { value: WAVES.map((W) => new THREE.Vector4(W.k, W.amp, W.qa, W.w)) },
    uPh: { value: WAVES.map((W) => W.ph) },
    uEnv: { value: envRT.texture },
    uSky: { value: skyRT.texture },
    uSkyOn: { value: 0 }, // the sky alone has been caught (no dome: ?sky=0, the far sea uses the cube above)
    uNorm: { value: normTex },
    uShore: { value: shoreTex },
    uShoreBox: { value: new THREE.Vector4(SB.x0, SB.z0, 1 / (SB.w * SB.res), 1 / (SB.h * SB.res)) },
    uRing: { value: new THREE.Vector3(RC[0], RC[1], BEACH.r) }, // Sendy Beach's waterline round the ring (terrain.js)
    uSun: { value: sun },
    uSunCol: { value: new THREE.Color("#ffd2a8") },
    uDeep: { value: new THREE.Color("#06123a") },
    uShallow: { value: new THREE.Color("#0f6f86") },
    uScatter: { value: new THREE.Color("#1fd6b8").multiplyScalar(0.55) },
    uFoamCol: { value: new THREE.Color("#e9e4ff").multiplyScalar(0.9) },
    uUw: { value: new THREE.Color("#0a3550") },
    uDetail: { value: 1 },
    uHorizon: { value: new THREE.Vector2(700, 2100) },
    uRip: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0)) },
    // the surf patch's footprint, cut out of the open sea (A: the middle x, z, its bearing, the shore's radius; B: on, half
    // its length along the shore, its nearest and furthest m out)
    uCutA: { value: new THREE.Vector4() },
    uCutB: { value: new THREE.Vector4() },
  };
  const fogU = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  // S: the surf patch's additions (surf/index.js: its uniforms and sum, where its vertices are, its height and slope)
  const waterVert = (nw, S = null) => /* glsl */ `
    #define NW ${nw}
    uniform float uTime;
    uniform float uAmp;
    uniform vec3 uCam;
    uniform vec2 uFade;
    uniform vec2 uDir[NW];
    uniform vec4 uWave[NW];
    uniform float uPh[NW];
    varying vec3 vW;
    varying vec3 vN;
    varying float vCrest;
    varying float vSurf;
    ${S ? S.head : `uniform vec3 uRing;
${SHORE_GLSL}`}
    #include <fog_pars_vertex>
    void main() {
      ${S ? S.pos : "vec4 wp = modelMatrix * vec4(position, 1.0);"}
      vec2 p = wp.xz;
      vSurf = 0.0;
      float f = uAmp * (1.0 - smoothstep(uFade.x, uFade.y, distance(p, uCam.xz)));
      vec3 d = vec3(0.0);
      vec3 n = vec3(0.0, 1.0, 0.0);
      float crest = 0.0, amps = 0.0;
      for (int i = 0; i < NW; i++) {
        vec4 W = uWave[i];
        float th = W.x * dot(uDir[i], p) - W.w * uTime + uPh[i];
        float c = cos(th), s = sin(th);
        d.xz += W.z * uDir[i] * c;
        d.y += W.y * s;
        n.xz -= uDir[i] * (W.x * W.y * c);
        n.y -= W.z * W.x * s;
        crest += W.y * s;
        amps += W.y;
      }
      wp.xyz += d * f;
      n.xz *= f;
      n.y = 1.0 - (1.0 - n.y) * f;
      vCrest = crest / max(amps, 1e-4) * f; // (before the surf's and the shore break's own: theirs add to it)
      ${
        S
          ? S.add
          : `// the shore break round Sendy Beach (sea/shorebreak.js): its height, foam, and slope (for the light) from two
      // more looks, a little further out and a little along
      vec2 rv = p - uRing.xy;
      float sOut = uRing.z - length(rv);
      if (sOut > ${(-BREAKER.sand).toFixed(1)} && sOut < ${BREAKER.start.toFixed(1)}) {
        float th = atan(rv.y, rv.x), fo, f1, f2;
        float sh = breakerAt(th, sOut, uTime, fo);
        float hS = breakerAt(th, sOut + 0.6, uTime, f1), hA = breakerAt(th + 0.6 / uRing.z, sOut, uTime, f2);
        vec2 rd = rv / max(length(rv), 1.0), td = vec2(-rd.y, rd.x);
        wp.y += sh;
        n.xz -= (-rd * (hS - sh) + td * (hA - sh)) / 0.6;
        vSurf = fo;
        vCrest = max(vCrest, clamp(sh / 1.6, 0.0, 1.0) * 0.7);
      }`
      }
      vN = normalize(n);
      vW = wp.xyz;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const waterFrag = (nr, detail, surf = false) => /* glsl */ `
    #define NR ${nr}
    uniform float uTime;
    uniform samplerCube uEnv;
    uniform samplerCube uSky;
    uniform float uSkyOn;
    uniform sampler2D uNorm;
    uniform sampler2D uShore;
    uniform vec4 uShoreBox;
    uniform vec3 uRing;
    uniform vec3 uSun;
    uniform vec3 uSunCol;
    uniform vec3 uDeep;
    uniform vec3 uShallow;
    uniform vec3 uScatter;
    uniform vec3 uFoamCol;
    uniform vec3 uUw;
    uniform float uDetail;
    uniform vec2 uHorizon;
    uniform vec4 uRip[NR];
    uniform vec4 uCutA;
    uniform vec4 uCutB;
    varying float vSurf;
    varying vec3 vW;
    varying vec3 vN;
    varying float vCrest;
    #include <fog_pars_fragment>
    void main() {
      ${surf ? "" : `// under the surf patch the open sea isn't drawn (the patch is it, breaking waves and all)
      if (uCutB.x > 0.5) {
        vec2 cq = vW.xz - uCutA.xy;
        float ca = atan(cq.y, cq.x) - uCutA.z;
        ca = atan(sin(ca), cos(ca));
        float cs = uCutA.w - length(cq);
        if (abs(ca * uCutA.w) < uCutB.y && cs > uCutB.z && cs < uCutB.w) discard;
      }`}
      vec3 V = cameraPosition - vW;
      float dist = length(V);
      V /= dist;
      // the small chop: two scrolls of the tiling normal map, faded with distance (no aliasing glitter far off)
      float det = uDetail * (1.0 - smoothstep(30.0, 230.0, dist));
      vec4 t1 = texture2D(uNorm, vW.xz * 0.11 + uTime * vec2(0.021, 0.013));
      ${detail ? "vec4 t2 = texture2D(uNorm, vW.xz * 0.043 - uTime * vec2(0.009, 0.016));" : "vec4 t2 = t1.yxwz;"}
      vec2 dn = (t1.xy * 2.0 - 1.0) + (t2.xy * 2.0 - 1.0) * 0.8;
      vec3 N = vN;
      N.xz += dn * 0.2 * det;
      // ripple rings: splashes, strokes, wakes
      float rf = 0.0;
      for (int i = 0; i < NR; i++) {
        vec4 r = uRip[i];
        float age = uTime - r.z;
        if (r.w <= 0.0 || age < 0.0 || age > 2.6) continue;
        vec2 q = vW.xz - r.xy;
        float d = length(q) + 1e-3;
        float b = d - (0.3 + age * 2.4);
        float env = exp(-b * b * 2.2) * (1.0 - age / 2.6) * r.w;
        N.xz += (q / d) * sin(b * 9.0) * env * 0.55;
        rf += env * smoothstep(0.0, 0.5, 1.0 - age / 2.6);
      }
      N = normalize(N);
      vec2 suv = (vW.xz - uShoreBox.xy) * uShoreBox.zw;
      float inBox = step(0.0, suv.x) * step(0.0, suv.y) * step(suv.x, 1.0) * step(suv.y, 1.0);
      float shore = mix(30.0, texture2D(uShore, suv).r * 36.0 - 6.0, inBox);
      shore = min(shore, uRing.z - length(vW.xz - uRing.xy)); // (and Sendy Beach's sand round the ring: foam lapping, the shallows)
      float foamN = t1.a * 0.6 + t2.a * 0.4;
      float fogF = 0.0;
      vec3 fogC = vec3(0.0);
      #ifdef USE_FOG
        fogC = fogColor;
        #ifdef FOG_EXP2
          fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          fogF = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
      #endif
      vec3 col;
      float a;
      if (gl_FrontFacing) {
        float cosT = clamp(dot(N, V), 0.0, 1.0);
        float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        vec3 refl = min(textureLod(uEnv, R, 0.5 + 2.5 * (1.0 - det)).rgb, vec3(24.0)); // (a hot sun in the sky's cube stays finite)
        float shallow = 1.0 - smoothstep(0.0, 16.0, shore);
        vec3 body = mix(uDeep, uShallow, shallow * 0.8);
        // light through the crests, warmer on the side facing the sun
        body += uScatter * smoothstep(0.05, 0.9, vCrest) * (0.35 + 0.65 * max(0.0, dot(normalize(vec3(-V.x, 0.0, -V.z) + 1e-4), uSun)));
        float rs = max(dot(R, uSun), 0.0);
        vec3 spec = uSunCol * (pow(rs, 900.0) * 5.0 + pow(rs, 60.0) * 0.12);
        float bodyA = mix(0.74, 0.95, smoothstep(1.0, 24.0, shore));
        col = refl * F + spec + body * bodyA * (1.0 - F);
        a = 1.0 - (1.0 - bodyA) * (1.0 - F);
        // foam: lines lapping at the rock, the crests, the ripple rings
        float lap = smoothstep(2.4, 0.0, shore + (foamN - 0.5) * 1.6) * (0.5 + 0.5 * sin(shore * 3.1 - uTime * 1.7));
        float crestF = smoothstep(0.7, 0.98, vCrest + (foamN - 0.5) * 0.4);
        float foam = clamp(lap + crestF * 0.6 + rf * 0.35, 0.0, 1.0) * smoothstep(0.45, 0.75, foamN + 0.12);
        foam *= 1.0 - smoothstep(120.0, 420.0, dist);
        col = mix(col, uFoamCol, foam * 0.75);
        a = mix(a, 1.0, foam * 0.75);${surf ? `
        ${surf === "open" ? "if (vSurf > 0.003) { // (the open sea: only its shore break round Sendy Beach)" : "{"}
        // the surf: light through the thin water near a steep face's top (turquoise, brighter with the sun behind it),
        // then the whitewater: thick and bright where it's churning, lace where it's thinning out behind the bore
        float sFace = smoothstep(0.35, 0.95, vCrest) * smoothstep(0.25, 0.75, 1.0 - abs(vN.y));
        float sBack = 0.45 + 0.55 * max(0.0, dot(normalize(vec3(-V.x, 0.0, -V.z) + 1e-4), uSun));
        col += uScatter * sFace * sBack * 1.6 * (1.0 - foam);
        float sChurn = smoothstep(0.45, 0.95, vSurf);
        float sN = texture2D(uNorm, vW.xz * 0.31 + vec2(uTime * 0.013, 0.0)).a * 0.65 + foamN * 0.35;
        float sVein = smoothstep(0.8, 0.96, 1.0 - abs(sN * 2.0 - 1.0)); // (foam lace: thin veins round the gaps)
        float sLace = max(sVein, smoothstep(0.6, 0.75, sN) * 0.6) * smoothstep(0.03, 0.4, vSurf);
        float sFoam = max(sChurn * smoothstep(0.05, 0.4, sN + sChurn * 0.5), sLace * 0.85) * (1.0 - smoothstep(160.0, 460.0, dist));
        vec3 sLit = uFoamCol * (0.95 + 0.3 * max(0.0, dot(N, uSun))) + uSunCol * 0.05;
        col = mix(col, sLit, sFoam * 0.95);
        a = mix(a, 1.0, sFoam * 0.95);
        }` : ""}
        // far off: the fog, then the sky itself, in the very direction you look (from the shore that's the horizon; from
        // high up it's the sky under the horizon, which the dome draws past the sea's far edge): no seam, no band
        col = mix(col, fogC, fogF);
        a = mix(a, 1.0, fogF);
        float hz = smoothstep(uHorizon.x, uHorizon.y, dist);
        vec3 hd = normalize(vec3(-V.x, min(-V.y, 0.002), -V.z));
        vec3 hor = min(uSkyOn > 0.5 ? textureCube(uSky, hd).rgb : textureLod(uEnv, hd, 1.5).rgb, vec3(6.0));
        col = mix(col, hor, hz);
        a = mix(a, 1.0, hz);
      } else {
        // from under the water: the sky through Snell's window, the deep mirrored outside it
        vec3 I = -V;
        vec3 Tr = refract(I, -N, 1.33);
        float ci = dot(I, N);
        float win = smoothstep(0.62, 0.7, ci) * step(1e-5, dot(Tr, Tr));
        vec3 sky = min(textureLod(uEnv, normalize(Tr + vec3(0.0, 1e-4, 0.0)), 1.0).rgb, vec3(6.0)) * 1.35 + vec3(0.25, 0.55, 0.6) * 0.35;
        vec3 deep = uUw * (0.55 + 0.25 * foamN);
        col = mix(deep, sky, win);
        float rimE = (ci - 0.66) * 26.0; // (no pow() of a negative: it's NaN on some GPUs, and the bloom spreads it)
        col += vec3(0.5, 0.9, 1.0) * 0.5 * exp(-rimE * rimE); // the window's bright rim
        col += vec3(0.6, 0.95, 1.0) * rf * 0.35;
        a = mix(1.0, 0.86, win);
        col = mix(col, fogC, fogF * 0.85);
        a = mix(a, 1.0, fogF);
      }
      gl_FragColor = vec4(max(col, vec3(0.0)), clamp(a, 0.0, 1.0));
    }`;
  const mats = {};
  function waterMat(tier) {
    if (mats[tier]) return mats[tier];
    const c = TIER[tier];
    const m = new THREE.ShaderMaterial({
      uniforms: { ...fogU, ...U },
      vertexShader: waterVert(c.waves),
      fragmentShader: waterFrag(c.ripples, tier >= 3, "open"),
      fog: true,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    m.name = `Sea_t${tier}`;
    return (mats[tier] = m);
  }
  /** The surf patch (surf/index.js): a mesh of geometry, drawn as the sea with its surf added: { head, pos, add, uniforms }. */
  function surfPatch(geometry, S) {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...fogU, ...U, ...S.uniforms },
      vertexShader: waterVert(TIER[tierNow].waves, S),
      fragmentShader: waterFrag(TIER[tierNow].ripples, tierNow >= 3, true),
      fog: true,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    m.name = "Sea_surf";
    const mesh = new THREE.Mesh(geometry, m);
    mesh.name = "surf-patch";
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    group.add(mesh);
    return mesh;
  }
  // the grid: dense round the camera, stretching out to the horizon (x = A|u| + B|u|⁴)
  const geos = {};
  function waterGeo(tier) {
    if (geos[tier]) return geos[tier];
    const { n, a } = TIER[tier];
    const b = SEA_R - a;
    const map = (u) => Math.sign(u) * (a * Math.abs(u) + b * Math.abs(u) ** 4);
    const pos = new Float32Array((n + 1) * (n + 1) * 3);
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const k = (j * (n + 1) + i) * 3;
        pos[k] = map((i / n) * 2 - 1);
        pos[k + 1] = 0;
        pos[k + 2] = map((j / n) * 2 - 1);
      }
    const idx = new ((n + 1) * (n + 1) > 65535 ? Uint32Array : Uint16Array)(n * n * 6);
    let q = 0;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const v = j * (n + 1) + i, vb = v + n + 1;
        idx[q++] = v;
        idx[q++] = vb;
        idx[q++] = v + 1;
        idx[q++] = v + 1;
        idx[q++] = vb;
        idx[q++] = vb + 1;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), SEA_R * 1.5);
    return (geos[tier] = g);
  }
  let tierNow = eng.tier;
  const water = new THREE.Mesh(waterGeo(tierNow), waterMat(tierNow));
  water.name = "sea-surface";
  water.frustumCulled = false;
  water.renderOrder = -1; // before every other see-through thing: spray over it stays in front
  group.add(water);
  hideForEnv.push(group);

  // --- the seabed: sand dunes, the old neon grid glowing on it, caustics -------------------------------------------
  const bedU = {
    uTime: T,
    uCaus: { value: 0.7 },
    uSand: { value: new THREE.Color("#3a3070") },
    uSand2: { value: new THREE.Color("#1c1840") },
    uGridA: { value: new THREE.Color("#00e5ff").multiplyScalar(0.9) },
    uGridB: { value: new THREE.Color("#ff2bd6").multiplyScalar(0.9) },
    uLight: { value: new THREE.Vector3(0.3, 1, 0.2).normalize() },
    uAbove: { value: 1 }, // the camera is over the water: the sand sinks into the deep blue (the water over it)
    uDeepC: { value: new THREE.Color("#040b26") },
    uBedBox: { value: new THREE.Vector4(bx0 - 420, bz0 - 420, bx1 + 420, bz1 + 420) }, // the sand's edge (the bed, below)
    // the dive light (sea/torch.js): where it is, where it points, how bright (0 off), its cone's cosine
    uTorchPos: { value: new THREE.Vector3() },
    uTorchDir: { value: new THREE.Vector3(0, -1, 0) },
    uTorchK: { value: 0 },
    uTorchCos: { value: 0.9 },
  };
  const bedMat = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...bedU },
    fog: true,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vNrm;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vNrm = normal;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #define TAU 6.28318530718
      uniform float uTime;
      uniform float uCaus;
      uniform vec3 uSand;
      uniform vec3 uSand2;
      uniform vec3 uGridA;
      uniform vec3 uGridB;
      uniform vec3 uLight;
      uniform float uAbove;
      uniform vec3 uDeepC;
      uniform vec4 uBedBox;
      uniform vec3 uTorchPos;
      uniform vec3 uTorchDir;
      uniform float uTorchK;
      uniform float uTorchCos;
      varying vec3 vW;
      varying vec3 vNrm;
      #include <fog_pars_fragment>
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0)), f.x), f.y); }
      float line(float x, float w) { float fx = abs(fract(x) - 0.5); float aa = max(fwidth(x), 1e-4); return 1.0 - smoothstep(w - aa, w + aa, 0.5 - fx); }
      // tileable water caustics (after joltz0r's shader)
      float caustic(vec2 uv, float t) {
        vec2 p = mod(uv * TAU, TAU) - 250.0;
        vec2 i = p;
        float c = 1.0;
        float inten = 0.005;
        for (int n = 0; n < 4; n++) {
          float tt = t * (1.0 - (3.5 / float(n + 1)));
          i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
          c += 1.0 / max(length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten))), 1e-3);
        }
        c /= 4.0;
        c = 1.17 - pow(max(c, 0.0), 1.4);
        return min(pow(abs(c), 8.0), 4.0);
      }
      void main() {
        vec2 q = vW.xz;
        // the sand's last 160 m before its edge thin to one even colour, which the plain floor past it (the skirt) keeps:
        // no line where the sand stops, seen through the sea
        float e = min(min(q.x - uBedBox.x, uBedBox.z - q.x), min(q.y - uBedBox.y, uBedBox.w - q.y));
        float plain = 1.0 - smoothstep(0.0, 160.0, e);
        // (the sand's average: its colour, the grid's lines (about 4% of the floor) and the caustics)
        vec3 c = mix(uSand2, uSand, 0.5) * 0.82 * (0.42 + 0.58 * max(uLight.y, 0.0)) + mix(uGridA, uGridB, 0.5) * 0.04 + vec3(0.35, 0.85, 1.0) * 0.13 * uCaus;
        vec2 g = q / 12.0;
        float gl = max(line(g.x, 0.02), line(g.y, 0.02)); // (out here: its derivatives need every pixel of the quad)
        // past the shelf the sun barely reaches: the sand darkens and the caustics fade (the grid's neon still glows)
        float lk = exp(-max(0.0, -2.2 - vW.y - 19.0) / 28.0);
        c *= 0.32 + 0.68 * lk;
        if (plain < 0.999) {
          float n = vn(q * 0.15) * 0.6 + vn(q * 0.6) * 0.3 + vn(q * 2.3) * 0.1;
          vec3 s = mix(uSand2, uSand, n);
          s *= 0.82 + 0.18 * sin(q.x * 0.9 + sin(q.y * 0.35) * 2.0 + n * 3.0);
          s *= 0.42 + 0.58 * max(dot(normalize(vNrm), uLight), 0.0);
          s *= 0.32 + 0.68 * lk;
          vec3 gc = mix(uGridA, uGridB, 0.5 + 0.5 * sin(q.x * 0.004 + uTime * 0.15));
          s += gc * gl * (0.4 + 0.2 * sin(uTime * 0.8 + (g.x + g.y) * 0.7));
          float ca = caustic(q / 15.0, uTime * 0.45) * 0.7 + caustic(q / 6.3 + 0.37, uTime * 0.6) * 0.3;
          s += vec3(0.35, 0.85, 1.0) * ca * uCaus * lk;
          c = mix(s, c, plain);
        }
        // the dive light: the sand in its cone, brightest near the lamp
        if (uTorchK > 0.0) {
          vec3 tl = vW - uTorchPos;
          float td = length(tl);
          float cone = smoothstep(uTorchCos - 0.1, uTorchCos + 0.14, dot(tl / max(td, 1e-3), uTorchDir));
          cone *= cone; // (a soft-edged pool, brightest in the middle)
          float lit = uTorchK * cone * max(0.0, dot(normalize(vNrm), -tl / max(td, 1e-3))) / (1.0 + 0.012 * td * td);
          c += mix(uSand2, uSand, 0.6) * vec3(1.0, 0.95, 0.85) * lit * 2.4 + vec3(0.06, 0.05, 0.04) * lit;
        }
        c = mix(c, uDeepC, uAbove * (1.0 - exp(-max(0.0, -2.2 - vW.y) * 0.13)));
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float fogF = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          c = mix(c, fogColor, fogF);
        #endif
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  bedMat.name = "Seabed";
  yield;
  const bed = yield* (function* () {
    // (finer than the dunes alone need: the drop to the deep is steep)
    const M = 420, x0 = bx0 - M, x1 = bx1 + M, z0 = bz0 - M, z1 = bz1 + M, n = eng.tier >= 3 ? 220 : eng.tier === 2 ? 160 : 120;
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, n, n).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position;
    yield;
    for (let i = 0; i < p.count; i++) p.setY(i, bedAt(p.getX(i), p.getZ(i)));
    yield;
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, bedMat);
    m.name = "seabed";
    return m;
  })();
  group.add(bed);
  // the plain deep floor past the sand, out beyond where the sea can be seen: four strips from the sand's edge (its very
  // vertices: no crack) to 9 km further out, so what shows through the sea past the sand is the same deep floor
  const skirt = (() => {
    const M = 420, x0 = bx0 - M, x1 = bx1 + M, z0 = bz0 - M, z1 = bz1 + M, n = eng.tier >= 3 ? 220 : eng.tier === 2 ? 160 : 120, BIG = 9000;
    const X0 = x0 - BIG, X1 = x1 + BIG, Z0 = z0 - BIG, Z1 = z1 + BIG;
    const pos = [], idx = [];
    const side = (ax, az, bx, bz, Ax, Az, Bx, Bz) => {
      const o = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        pos.push(x, bedAt(x, z), z, Ax + (Bx - Ax) * t, SEABED_Y, Az + (Bz - Az) * t);
      }
      for (let i = 0; i < n; i++) {
        const a = o + i * 2, b = a + 2;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    };
    side(x0, z0, x1, z0, X0, Z0, X1, Z0);
    side(x1, z0, x1, z1, X1, Z0, X1, Z1);
    side(x1, z1, x0, z1, X1, Z1, X0, Z1);
    side(x0, z1, x0, z0, X0, Z1, X0, Z0);
    // every triangle faces up (the sea looks down on it)
    for (let k = 0; k < idx.length; k += 3) {
      const [a, b, c] = [idx[k] * 3, idx[k + 1] * 3, idx[k + 2] * 3];
      const ux = pos[b] - pos[a], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vz = pos[c + 2] - pos[a + 2];
      if (uz * vx - ux * vz < 0) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, bedMat);
    m.name = "seabed-skirt";
    m.frustumCulled = false;
    return m;
  })();
  group.add(skirt);
  yield;

  // --- under the water: a dome of sea round the camera, light shafts, drifting motes ----------------------------
  const UW = { top: new THREE.Color("#1c6f8c"), mid: new THREE.Color("#0b3550"), bot: new THREE.Color("#020a18") };
  const domeU = { uTop: { value: UW.top.clone() }, uMid: { value: UW.mid.clone() }, uBot: { value: UW.bot.clone() } };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: domeU,
      vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uBot; varying vec3 vDir;
        void main() { vec3 d = normalize(vDir); vec3 c = mix(uMid, uTop, smoothstep(0.0, 0.9, d.y)); c = mix(c, uBot, smoothstep(0.0, -0.75, d.y)); gl_FragColor = vec4(c, 1.0); }`,
      side: THREE.BackSide,
      fog: false,
      depthWrite: true,
    }),
  );
  dome.name = "sea-dome";
  dome.renderOrder = -5;
  dome.frustumCulled = false;
  dome.visible = false;
  scene.add(dome);
  const uwFog = new THREE.FogExp2(UW.mid.getHex(), 0.042);
  let aboveFog = null, underNow = false;

  // light shafts from the surface, swaying, round the camera (MSAA can carry a varying a hair outside the triangle, so
  // vUv is clamped: a pow() of a negative is NaN on some GPUs, and the bloom spreads one NaN over the whole screen)
  const rayMat = new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uA; varying vec2 vUv;
      void main() { float e = sin(vUv.x * 3.14159); float y = clamp(vUv.y, 0.0, 1.0); float a = e * e * y * sqrt(y) * uA; gl_FragColor = vec4(vec3(0.5, 0.92, 1.0) * a, 1.0); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  rayMat.name = "Neon_seaRays";
  const rayGeo = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0);
  const rays = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(rayGeo, rayMat);
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 6;
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.1) * 0.4;
    rays.push({ m, a, r: 6 + ((i * 37) % 30), w: 1.2 + ((i * 13) % 5) * 0.5, len: 14 + ((i * 11) % 10), ph: i * 1.7 });
    scene.add(m);
  }
  // drifting motes (marine snow), wrapped round the camera in the vertex shader
  const SNOW = 320;
  const snowGeo = new THREE.BufferGeometry();
  {
    const p = new Float32Array(SNOW * 3), s = new Float32Array(SNOW);
    for (let i = 0; i < SNOW; i++) {
      p[i * 3] = Math.random() * 36;
      p[i * 3 + 1] = Math.random() * 36;
      p[i * 3 + 2] = Math.random() * 36;
      s[i] = 0.04 + Math.random() * 0.06;
    }
    snowGeo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    snowGeo.setAttribute("aSize", new THREE.BufferAttribute(s, 1));
    snowGeo.setDrawRange(0, SNOW);
  }
  const snowU = { uCam: { value: new THREE.Vector3() }, uTime: T, uPx: { value: 600 }, uSurf: { value: WATER_Y } };
  const snow = new THREE.Points(
    snowGeo,
    new THREE.ShaderMaterial({
      uniforms: snowU,
      vertexShader: `attribute float aSize; uniform vec3 uCam; uniform float uTime; uniform float uPx; uniform float uSurf; varying float vA;
        void main() {
          vec3 p = position + vec3(sin(uTime * 0.2 + position.y) * 0.6, -uTime * 0.12, cos(uTime * 0.17 + position.x) * 0.6);
          p = uCam + mod(p - uCam + 18.0, 36.0) - 18.0;
          vA = step(p.y, uSurf - 0.2);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPx / max(0.5, -mv.z);
          vA *= smoothstep(18.0, 6.0, -mv.z);
        }`,
      fragmentShader: `varying float vA; void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.1, d) * vA * 0.55; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.75, 0.95, 1.0) * a, a); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  snow.frustumCulled = false;
  snow.visible = false;
  snow.renderOrder = 6;
  scene.add(snow);

  // --- spray and bubbles: one pool (nothing is made while you play) ----------------------------------------------
  const NP = 480;
  const pp = new Float32Array(NP * 3), pv = new Float32Array(NP * 3), ps = new Float32Array(NP), pa = new Float32Array(NP), pk = new Float32Array(NP), pl = new Float32Array(NP), pm = new Float32Array(NP);
  const pGeo = new THREE.BufferGeometry();
  const PA = new THREE.BufferAttribute(pp, 3).setUsage(THREE.DynamicDrawUsage);
  const SA = new THREE.BufferAttribute(ps, 1).setUsage(THREE.DynamicDrawUsage);
  const AA = new THREE.BufferAttribute(pa, 1).setUsage(THREE.DynamicDrawUsage);
  const KA = new THREE.BufferAttribute(pk, 1).setUsage(THREE.DynamicDrawUsage);
  pGeo.setAttribute("position", PA);
  pGeo.setAttribute("aSize", SA);
  pGeo.setAttribute("aAlpha", AA);
  pGeo.setAttribute("aKind", KA);
  const partU = { uPx: { value: 600 } };
  const parts = new THREE.Points(
    pGeo,
    new THREE.ShaderMaterial({
      uniforms: partU,
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute float aKind; uniform float uPx; varying float vA; varying float vK;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(aSize * uPx / max(0.4, -mv.z), 42.0); vA = aAlpha * smoothstep(0.6, 1.6, -mv.z); vK = aKind; }`,
      fragmentShader: `varying float vA; varying float vK;
        void main() {
          vec2 c = gl_PointCoord - 0.5; float d = length(c); float a;
          vec3 col;
          if (vK > 0.5) { // a bubble: a thin ring, a shine, a faint fill
            a = (smoothstep(0.5, 0.42, d) * smoothstep(0.26, 0.42, d) * 0.85 + smoothstep(0.13, 0.0, length(c - vec2(-0.14, -0.15))) + 0.1 * smoothstep(0.5, 0.0, d)) * vA;
            col = vec3(0.82, 0.97, 1.0);
          } else { // spray: a soft drop
            a = smoothstep(0.5, 0.15, d) * vA;
            col = vec3(0.93, 0.97, 1.0);
          }
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true,
      depthWrite: false,
    }),
  );
  parts.frustumCulled = false;
  parts.renderOrder = 5;
  scene.add(parts);
  let pNext = 0, pLive = 0;
  /** kind 0 spray (falls, ends at the surface), 1 a bubble (rises, wobbles, pops at the surface). */
  function spawn(kind, x, y, z, vx, vy, vz, size, life) {
    const i = pNext;
    pNext = (pNext + 1) % NP;
    pp[i * 3] = x;
    pp[i * 3 + 1] = y;
    pp[i * 3 + 2] = z;
    pv[i * 3] = vx;
    pv[i * 3 + 1] = vy;
    pv[i * 3 + 2] = vz;
    ps[i] = size;
    pk[i] = kind;
    pl[i] = pm[i] = life;
    pLive = NP;
  }
  function stepParticles(dt) {
    if (!pLive) return;
    let any = 0;
    const t = T.value;
    for (let i = 0; i < NP; i++) {
      if (pl[i] <= 0) {
        pa[i] = 0;
        continue;
      }
      any++;
      pl[i] -= dt;
      const x = pp[i * 3], z = pp[i * 3 + 2];
      if (pk[i] > 0.5) {
        // a bubble: up, wobbling, and gone at the top
        pv[i * 3 + 1] = Math.min(pv[i * 3 + 1] + dt * 1.5, 1.6 + ps[i] * 4);
        pp[i * 3] += (pv[i * 3] + Math.sin(t * 7 + i) * 0.25) * dt;
        pp[i * 3 + 1] += pv[i * 3 + 1] * dt;
        pp[i * 3 + 2] += (pv[i * 3 + 2] + Math.cos(t * 6 + i * 1.3) * 0.25) * dt;
        pv[i * 3] *= 1 - dt * 2;
        pv[i * 3 + 2] *= 1 - dt * 2;
        if (pp[i * 3 + 1] > surfaceAt(x, z) - 0.05) {
          pl[i] = 0;
          if (ps[i] > 0.14) ripple(x, z, 0.12);
        }
      } else {
        pv[i * 3 + 1] -= 14 * dt;
        pp[i * 3] += pv[i * 3] * dt;
        pp[i * 3 + 1] += pv[i * 3 + 1] * dt;
        pp[i * 3 + 2] += pv[i * 3 + 2] * dt;
        if (pv[i * 3 + 1] < 0 && pp[i * 3 + 1] < surfaceAt(x, z)) pl[i] = 0;
      }
      const f = Math.max(0, pl[i] / pm[i]);
      pa[i] = pk[i] > 0.5 ? Math.min(1, f * 3) * 0.9 : f * 0.95;
    }
    if (!any) pLive = 0;
    PA.needsUpdate = SA.needsUpdate = AA.needsUpdate = KA.needsUpdate = true;
  }

  // --- ripples (the water shader's rings) ----------------------------------------------------------------------
  let ripNext = 0;
  function ripple(x, z, strength = 0.5) {
    const r = U.uRip.value[ripNext];
    ripNext = (ripNext + 1) % TIER[tierNow].ripples;
    r.set(x, z, T.value, strength);
  }
  /** A splash where something hit the water: a crown of spray, a ring, foam; strength 0..1. */
  function splash(x, z, strength = 0.5, reduced = false) {
    const y = surfaceAt(x, z);
    const n = Math.round((reduced ? 6 : 14) + strength * (reduced ? 8 : 34));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * (2 + strength * 3.5);
      spawn(0, x + Math.cos(a) * 0.3, y + 0.1, z + Math.sin(a) * 0.3, Math.cos(a) * s, 3 + Math.random() * (3 + strength * 7), Math.sin(a) * s, 0.12 + Math.random() * 0.14, 0.7 + Math.random() * 0.5);
    }
    ripple(x, z, 0.5 + strength * 0.6);
    if (strength > 0.45) setTimeout(() => ripple(x, z, 0.4), 260);
    // and a gulp of bubbles under it
    for (let i = 0; i < 6 + strength * 14; i++) spawn(1, x + (Math.random() - 0.5) * 1.2, y - 0.6 - Math.random() * (1 + strength * 2.5), z + (Math.random() - 0.5) * 1.2, 0, 0.5, 0, 0.08 + Math.random() * 0.14, 2 + Math.random());
  }
  function bubbles(x, y, z, n = 5, spread = 0.15) {
    for (let i = 0; i < n; i++) spawn(1, x + (Math.random() - 0.5) * spread, y + Math.random() * 0.2, z + (Math.random() - 0.5) * spread, (Math.random() - 0.5) * 0.4, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4, 0.06 + Math.random() * 0.09, 2.5 + Math.random() * 1.5);
  }

  // --- sounds: made from the chiptune voices (sounds.js) -----------------------------------------------------
  const { voice, noise } = Chip;
  Chip.define("splash", (c, o, { k = 0.5 } = {}) => {
    noise(c, o, { d: 0.18 + k * 0.32, g: 0.03 + k * 0.05, hp: 500 - k * 300 });
    voice(c, o, { type: "triangle", f0: 220 - k * 80, f1: 60, d: 0.2 + k * 0.2, g: 0.04 + k * 0.05 });
    noise(c, o, { at: 0.08, d: 0.3, g: 0.012 + k * 0.02, hp: 2400 });
  });
  Chip.define("stroke", (c, o, { k = 0.5 } = {}) => noise(c, o, { d: 0.09, g: 0.004 + k * 0.006, hp: 1600 }));
  Chip.define("bubble", (c, o) => [0, 0.06, 0.12].forEach((at, i) => voice(c, o, { type: "sine", f0: 500 + i * 140 + Math.random() * 80, f1: 900 + i * 200, at, d: 0.05, g: 0.016 })));
  Chip.define("gasp", (c, o) => {
    noise(c, o, { d: 0.22, g: 0.02, hp: 900 });
    voice(c, o, { type: "triangle", f0: 392, f1: 523, at: 0.05, d: 0.16, g: 0.03 });
  });
  Chip.define("lowAir", (c, o) => [0, 0.16].forEach((at) => voice(c, o, { type: "square", f0: 880, f1: 830, at, d: 0.07, g: 0.02 })));
  Chip.define("outOfAir", (c, o) => {
    [784, 659, 523].forEach((f, i) => voice(c, o, { type: "triangle", f0: f, at: i * 0.08, d: 0.1, g: 0.035 }));
    noise(c, o, { at: 0.2, d: 0.3, g: 0.02, hp: 700 });
  });
  Chip.define("dashWater", (c, o) => {
    noise(c, o, { d: 0.4, g: 0.035, hp: 700 });
    voice(c, o, { type: "triangle", f0: 160, f1: 520, d: 0.3, g: 0.05 });
  });
  Chip.define("climb", (c, o) => {
    voice(c, o, { type: "triangle", f0: 262, f1: 523, d: 0.18, g: 0.035 });
    noise(c, o, { at: 0.1, d: 0.2, g: 0.015, hp: 1400 });
  });
  Chip.define("dive", (c, o) => voice(c, o, { type: "triangle", f0: 523, f1: 196, d: 0.25, g: 0.03 }));

  // --- the HUD: the air meter, the depth, the underwater tint -------------------------------------------------
  if (!document.querySelector('link[href="/css/meta-ocean.css"]')) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/css/meta-ocean.css";
    document.head.append(css);
  }
  const tint = document.createElement("div");
  tint.className = "meta-under";
  tint.setAttribute("aria-hidden", "true");
  layer.prepend(tint);
  const meter = document.createElement("div");
  meter.className = "meta-breath";
  meter.setAttribute("role", "status");
  meter.innerHTML = `<i aria-hidden="true">🫧</i><b>Air</b><span class="meta-breath-bar"><span></span></span><small></small>`;
  meter.hidden = true;
  layer.append(meter);
  const meterBar = meter.querySelector(".meta-breath-bar > span"), meterTxt = meter.querySelector("small"), meterIcon = meter.querySelector("i"), meterName = meter.querySelector("b");
  const H = { shown: false, k: -1, txt: "", state: "", tint: "", tank: "" };
  function drawHud(reduced) {
    const on = swim.swimming && (swim.under || swim.breath < 0.995);
    if (on !== H.shown) {
      H.shown = on;
      meter.hidden = !on;
    }
    if (on) {
      const k = Math.round(swim.breath * 100);
      if (k !== H.k) {
        H.k = k;
        meterBar.style.transform = `scaleX(${k / 100})`;
      }
      const tank = scuba.on ? "1" : "";
      if (tank !== H.tank) {
        H.tank = tank;
        meter.dataset.tank = tank;
        meterIcon.textContent = tank ? "🤿" : "🫧";
        meterName.textContent = tank ? "Tank" : "Air";
      }
      const st = swim.outOfBreath ? "out" : swim.breath < SWIM.low ? "low" : "ok";
      if (st !== H.state) {
        H.state = st;
        meter.dataset.state = st;
      }
      const d = Math.round(swim.depth);
      const txt = swim.outOfBreath ? "Up!" : swim.under ? `${d} m` : `${Math.round(swim.breath * SWIM.breath)} s`;
      if (txt !== H.txt) {
        H.txt = txt;
        meterTxt.textContent = txt;
        meter.setAttribute("aria-label", swim.outOfBreath ? "Out of air: swimming up" : `${scuba.on ? "Scuba tank" : "Air"} ${k}%${swim.under ? `, ${d} metres down` : ""}`);
      }
    }
    const tt = underNow ? (swim.outOfBreath || (swim.under && swim.breath < SWIM.low) ? "low" : "on") : "";
    if (tt !== H.tint) {
      H.tint = tt;
      tint.className = `meta-under${tt ? ` is-${tt}` : ""}${reduced ? " is-still" : ""}`;
    }
  }

  // --- swimming ----------------------------------------------------------------------------------------------
  const api = {}; // (filled below; sealife and swim read it)
  const swim = createSwim({
    player,
    ocean: { surfaceAt, seabedAt: bedAt, rockAt, fieldMin },
    colliders,
    layout,
    bus,
    talking: () => document.documentElement.classList.contains("meta-talking") && sealife.talkingToSea(),
    tank: () => scuba.on,
    speedK: () => help.speedK,
  });
  // scuba gear, on by itself deep down (sea/scuba.js); the dolphins that help (sea/dolphins.js); others' gear too
  const scuba = createScuba(avatar);
  const help = createDolphinHelp({ offers: () => P.meta3d?.dolphins !== "off" });
  const reducedNow = () => document.documentElement.classList.contains("motion-off") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mouth = new THREE.Vector3();
  const headAt = (out) => out.set(player.pos.x + Math.sin(player.yaw) * 0.35, player.pos.y + SWIM.centre + 0.35, player.pos.z + Math.cos(player.yaw) * 0.35);
  bus.on("swimStart", ({ p, impact, pound }) => {
    const red = reducedNow();
    splash(p.x, p.z, Math.max(0.25, impact), red);
    Chip.play("splash", { k: Math.max(0.3, impact) });
    avatar.squash(-0.4 - impact * 0.4);
    if (pound && !red) cam.shake(0.5, red);
    if (!P.meta3d?.swimSeen) {
      P.meta3d = { ...(P.meta3d ?? {}), swimSeen: 1 };
      save();
      const how = controls.state.touch || matchMedia("(pointer: coarse)").matches ? "Stick to swim · hold ⤒ up · hold ⤓ dive · ⤒ at an island's edge to climb out" : controls.state.pad ? "Stick to swim · A up · B dive · A at an island's edge to climb out" : "WASD swim · Space up · C dive · Shift faster · swim into an island's edge to climb out";
      toast(`🌊 Splash! ${how}. Watch your 🫧 air under water.`, { ms: 7000 });
    }
  });
  bus.on("swimStop", ({ p, why }) => {
    if (why === "hop") splash(p.x, p.z, 0.35, reducedNow());
  });
  bus.on("swimStroke", ({ p, side, under, power }) => {
    if (reducedNow()) return;
    if (under) {
      if (Math.random() < 0.35) bubbles(p.x, p.y + SWIM.centre, p.z, 1, 0.4);
      return;
    }
    const yw = player.yaw, sx = Math.cos(yw) * side * 0.45, sz = -Math.sin(yw) * side * 0.45;
    const hx = p.x + sx + Math.sin(yw) * 0.6, hz = p.z + sz + Math.cos(yw) * 0.6;
    const y = surfaceAt(hx, hz);
    for (let i = 0; i < 3 + power * 4; i++) spawn(0, hx, y + 0.1, hz, (Math.random() - 0.5) * 1.5 - Math.sin(yw) * 0.8, 1.5 + Math.random() * 2.2, (Math.random() - 0.5) * 1.5 - Math.cos(yw) * 0.8, 0.08 + Math.random() * 0.08, 0.5 + Math.random() * 0.3);
    ripple(hx, hz, 0.25 + power * 0.2);
    Chip.play("stroke", { k: power });
  });
  bus.on("swimBubbles", ({ n }) => {
    // (with the gear on, a diver's breath out of the regulator's exhaust: a bigger burst)
    if (scuba.exhaust(mouth)) n += 5;
    else headAt(mouth);
    bubbles(mouth.x, mouth.y, mouth.z, n, 0.2);
    if (Math.random() < 0.5) Chip.play("bubble");
  });
  bus.on("swimDash", ({ p }) => {
    Chip.play("dashWater");
    const red = reducedNow();
    bubbles(p.x, p.y + SWIM.centre, p.z, red ? 6 : 18, 0.8);
    cam.kick(7, 0.12, red);
  });
  bus.on("swimClimb", () => Chip.play("climb"));
  bus.on("swimSurface", ({ p, gasp }) => {
    ripple(p.x, p.z, 0.45);
    if (gasp) Chip.play("gasp");
  });
  bus.on("swimUnder", ({ p }) => {
    Chip.play("dive");
    bubbles(p.x, p.y + SWIM.centre + 0.3, p.z, 6, 0.6);
  });
  bus.on("breathLow", () => Chip.play("lowAir"));
  bus.on("breathOut", () => {
    Chip.play("outOfAir");
    toast("🫧 Out of air: up you go! Catch your breath at the surface.", { kind: "gold", ms: 3200 });
  });

  // --- sea life and the talking sea NPCs ---------------------------------------------------------------------
  const sealife = yield* sealifeInSteps({ scene, eng, layout, colliders, ocean: Object.assign(api, { surfaceAt, seabedAt: bedAt, rockAt, fieldMin, shoreAt, addRock: (r) => rocks.push(r), bubbles, splash, ripple, WATER_Y }), player, bus, camera, labels, interact, entities });
  // the deep's 19 creatures and the helper pod (sea/creatures.js), and the pod's controls on the HUD (sea/hud.js)
  yield;
  const creatures = createCreatures({ scene, eng, ocean: api, deep, layout, camera, bumps });
  // coral reefs, the reef fish, bait balls and the deep's lanternfish (sea/reefs.js)
  yield;
  const reefs = createReefs({ scene, eng, ocean: api, deep, layout, camera });
  // the shipwrecks on the deep floor (sea/wrecks.js, sea/wreckspec.js): solid, drawn only near you
  yield;
  const wrecks = createWrecks({ scene, ocean: api, deep });
  // lily pads on the water near the shores, paths of them between islands, and their frogs (sea/lilies.js, sea/lilyplan.js)
  yield;
  const lilies = createLilies({ scene, eng, ocean: api, layout, player, avatar, bus, camera, entities });
  // the dive light on your mask (sea/torch.js): L or 🔦 under the water
  const torch = createTorch({ scene, camera, layer, bedU, scuba, bus });
  // the Sunken Treasure's chests on the deep floor (sea/treasure.js; game/meta/sunken.mjs)
  let treasure = null;
  import("./sea/treasure.js")
    .then((m) => (treasure = api.treasure = m.createTreasure({ scene, interact, bus, ocean: api })))
    .catch((e) => console.error("the Sunken Treasure could not start", e));
  function callDolphins() {
    if (swim.swimming) return help.call(true);
    // on a jet ski: they keep clear of it, and calling them never takes you off it (that was a dive in, off the ski)
    if (onJetski()) return toast("🐬 The dolphins keep clear of jet skis: step off (E) out at sea and they'll come.", { ms: 3600 }), false;
    // on land (the Menu): into the water near you first, then they come
    return Promise.resolve(api.panel?.diveIn()).then(() => setTimeout(() => help.call(swim.swimming), 450));
  }
  const onJetski = () => player.state.mount === "ride"; // (jetski.js has you this step)
  const dolphinHud = createDolphinHud({ layer, help, call: callDolphins, swimming: () => swim.swimming && !swim.climbing, riding: onJetski });
  let scubaSeen = Boolean(P.meta3d?.scubaSeen);
  Chip.define("dolphin", (c, o) => {
    [0, 0.05, 0.1, 0.15].forEach((at) => noise(c, o, { at, d: 0.025, g: 0.012, hp: 3800 })); // clicks
    voice(c, o, { type: "sine", f0: 1400 + Math.random() * 300, f1: 2600, at: 0.22, d: 0.22, g: 0.018, curve: "lin" }); // a whistle
    voice(c, o, { type: "sine", f0: 2500, f1: 1700, at: 0.44, d: 0.16, g: 0.014, curve: "lin" });
  });
  Chip.define("scuba", (c, o) => {
    noise(c, o, { d: 0.35, g: 0.016, hp: 2200 });
    voice(c, o, { type: "triangle", f0: 330, f1: 494, at: 0.1, d: 0.14, g: 0.025 });
  });

  // --- other swimmers: a splash going in, a wake, a breath of bubbles -------------------------------------------
  const others = new Map();
  function watchOthers(dt, reduced) {
    const c = camera.position;
    entities.each((e) => {
      const mo = e.avatar?.motion;
      if (!mo) return;
      const r = e.root.position;
      let o = others.get(e);
      if (!o) others.set(e, (o = { swim: mo.swim ?? 0, t: Math.random() }));
      const was = o.swim, now = mo.swim ?? 0;
      o.swim = now;
      if ((r.x - c.x) ** 2 + (r.z - c.z) ** 2 > 80 * 80) return;
      if (now || o.scuba) {
        o.scuba ??= createScuba(e.avatar);
        o.scuba.set(scubaNext(o.scuba.on, now !== 0, WATER_Y - (r.y + SWIM.centre)));
      }
      if (now && !was) splash(r.x, r.z, 0.5, reduced);
      o.t -= dt;
      if (o.t > 0) return;
      if (now === 2) {
        o.t = 0.45;
        ripple(r.x, r.z, 0.3);
      } else if (now === 3) {
        o.t = 2.4;
        bubbles(r.x, r.y + 1.2, r.z, 4, 0.3);
      } else o.t = 0.5;
    });
    if (others.size > 64) for (const e of others.keys()) if (!e.root.parent) others.delete(e);
  }

  // --- the camera: never on the waterline, never inside rock, and under with you when you dive --------------------
  const cv = new THREE.Vector3();
  function fixCamera() {
    const f = cam.state.focus, p = camera.position;
    let moved = false;
    // a swimmer under the surface takes the camera under too
    if (swim.swimming && swim.depth > 1.1) {
      const sAt = surfaceAt(p.x, p.z);
      if (p.y > sAt - 0.45) {
        const dy = p.y - f.y;
        const want = sAt - 0.45 - f.y;
        const k = dy > 1e-3 ? Math.max(0.25, Math.min(1, want / dy)) : 1;
        p.set(f.x + (p.x - f.x) * k, Math.min(p.y, sAt - 0.45), f.z + (p.z - f.z) * k);
        moved = true;
      }
    }
    // inside the islands' rock (the slab over a cliff, the tiers under it): up over the cliff's edge if the view is
    // clear from there (a swimmer by the rock is seen from over the land), else pull in along the view
    if (rockAt(p.x, p.y, p.z, 0.3) && f.y > WATER_Y - 1.5) {
      const up = Math.max(p.y, 1.2);
      let clear = true;
      for (let k = 0.15; k < 1 && clear; k += 0.15) if (rockAt(f.x + (p.x - f.x) * k, f.y + (up - f.y) * k, f.z + (p.z - f.z) * k, 0.25)) clear = false;
      if (clear) {
        p.y = up;
        moved = true;
      }
    }
    if (rockAt(p.x, p.y, p.z, 0.3)) {
      cv.subVectors(p, f);
      const L = cv.length();
      cv.multiplyScalar(1 / (L || 1));
      let t = L;
      for (let s = 0.4; s < L; s += 0.4)
        if (rockAt(f.x + cv.x * s, f.y + cv.y * s, f.z + cv.z * s, 0.3)) {
          t = Math.max(0.6, s - 0.4);
          break;
        }
      p.set(f.x + cv.x * t, f.y + cv.y * t, f.z + cv.z * t);
      moved = true;
    }
    // off the waterline (half a lens under the surface looks broken)
    const sAt = surfaceAt(p.x, p.z);
    if (Math.abs(p.y - sAt) < 0.32) {
      p.y = f.y < sAt - 0.2 ? sAt - 0.32 : sAt + 0.32;
      moved = true;
    }
    if (moved) cam.reaim ? cam.reaim() : camera.lookAt(f);
  }

  // --- every frame (after the camera) --------------------------------------------------------------------------
  const camP = new THREE.Vector3(), meC = new THREE.Vector3();
  let lastTier = 0, heading = 0, chopK = 1;
  function update(dt, t, reduced) {
    T.value += dt;
    // the quality ladder: the grid, the waves, the shading
    if (eng.tier !== lastTier) {
      lastTier = tierNow = eng.tier;
      water.geometry = waterGeo(tierNow);
      water.material = waterMat(tierNow);
      nWaves = TIER[tierNow].waves;
      U.uDetail.value = TIER[tierNow].detail * chopK;
      for (let i = TIER[tierNow].ripples; i < 8; i++) U.uRip.value[i].w = 0;
      ripNext = 0;
      for (let i = 0; i < rays.length; i++) rays[i].m.visible = false;
    }
    const wantAmp = tierNow <= 1 ? 0 : 1;
    if (ampK !== wantAmp) ampK = Math.abs(wantAmp - ampK) < 0.01 ? wantAmp : ampK + (wantAmp - ampK) * Math.min(1, dt * 1.5);
    U.uAmp.value = ampK;
    // the glitter path follows the sun (the sky keeps sky.js's SUN_DIR live), and goes out when it sets
    if (Sky.SUN_DIR) {
      sun.copy(Sky.SUN_DIR).normalize();
      U.uSunCol.value.copy(SUN_COL).multiplyScalar(Math.max(0, Math.min(1, (sun.y + 0.03) / 0.08)));
    }
    fixCamera();
    camP.copy(camera.position);
    U.uCam.value.copy(camP);
    // the grid follows the camera in whole steps of its near spacing (its vertices never swim); high up (flying, in
    // space) it spreads wider, so the sea still reaches the horizon
    const spread = Math.max(1, (camP.y - WATER_Y) / 60);
    const step = (TIER[tierNow].a / TIER[tierNow].n) * 2 * spread;
    water.scale.set(spread, 1, spread);
    water.position.set(Math.round(camP.x / step) * step, WATER_Y, Math.round(camP.z / step) * step);
    // under or over?
    const under = camP.y < surfaceAt(camP.x, camP.z);
    if (under !== underNow) {
      underNow = under;
      if (under) {
        aboveFog = scene.fog;
        scene.fog = uwFog;
      } else if (scene.fog === uwFog) scene.fog = aboveFog;
      dome.visible = snow.visible = under;
      if (!under) for (const r of rays) r.m.visible = false;
      bedU.uCaus.value = under ? 0.75 : 0.35;
      bedU.uAbove.value = under ? 0 : 1;
    }
    if (under) {
      // deeper is darker and closer: the first 22 m as the shelf always was, then on down into the deep's near-black blue
      const d = Math.max(0, WATER_Y - camP.y);
      const k = Math.min(1, d / 22), kd = Math.max(0, Math.min(1, (d - 18) / 92)), kd2 = kd * kd * (3 - 2 * kd);
      uwFog.color.copy(UW.mid).multiplyScalar((1 - k * 0.55) * (1 - kd2 * 0.82));
      uwFog.density = (0.036 + k * 0.03 + kd2 * 0.03) * torch.fogK;
      domeU.uMid.value.copy(uwFog.color);
      domeU.uTop.value.copy(UW.top).multiplyScalar((1 - k * 0.6) * (1 - kd2 * 0.88));
      domeU.uBot.value.copy(UW.bot).multiplyScalar(1 - kd2 * 0.7);
      dome.position.copy(camP);
      snowU.uCam.value.copy(camP);
      snowU.uPx.value = eng.h / (2 * Math.tan((camera.fov * Math.PI) / 360));
      snow.geometry.setDrawRange(0, TIER[tierNow].snow);
      // light shafts round you, swaying, fading with depth
      const nr = reduced ? Math.min(4, TIER[tierNow].rays) : TIER[tierNow].rays;
      rayMat.uniforms.uA.value = 0.16 * (1 - k * 0.7) * (1 - Math.min(1, Math.max(0, (d - 10) / 35)));
      for (let i = 0; i < rays.length; i++) {
        const r = rays[i], m = r.m;
        m.visible = i < nr;
        if (!m.visible) continue;
        const a = r.a + Math.sin(t * 0.05 + r.ph) * 0.3;
        const x = camP.x + Math.sin(a) * r.r, z = camP.z + Math.cos(a) * r.r;
        m.position.set(x, surfaceAt(x, z) - 0.1, z);
        m.scale.set(r.w * (1 + 0.25 * Math.sin(t * 0.7 + r.ph)), r.len, 1);
        m.rotation.set(Math.sin(t * 0.3 + r.ph) * 0.12, Math.atan2(camP.x - x, camP.z - z), Math.sin(t * 0.23 + r.ph) * 0.12);
      }
    }
    partU.uPx.value = eng.h / (2 * Math.tan((camera.fov * Math.PI) / 360));
    stepParticles(dt);
    // the sky in the water, a side at a time, each now and then (all six right after one another at first)
    envT -= dt;
    envAgo += dt;
    // (and soon after a big climb or drop: the sky high up isn't the sky down here)
    if (!SEE.room) {
      // (nor what wasn't ready to be drawn then: patient.js)
      if (!rush && envAgo > 0.8 && (Math.abs(camP.y - envY) > Math.max(25, Math.abs(envY) * 0.2) || (envAgo > 2 && patienceOf(renderer).missed))) rush = 6;
      if (rush === 6) (envY = camP.y), (envAgo = 0);
      if (rush || envT <= 0) {
        rush = Math.max(0, rush - 1);
        envT = TIER[tierNow].env / (SEE.on && standalone() ? 1 : 6);
        captureSky();
      }
    }
    watchOthers(dt, reduced);
    sealife.update(dt, t, reduced, under);
    // the deep: your gear on or off, the dolphins' say, the creatures and the helper pod
    const pp = player.pos, inWater = swim.swimming && !swim.climbing;
    const wasOn = scuba.on;
    scuba.set(scubaNext(scuba.on, inWater, swim.depth));
    if (scuba.on && !wasOn) {
      Chip.play("scuba");
      bubbles(pp.x, pp.y + SWIM.centre + 0.4, pp.z, reduced ? 4 : 10, 0.5);
      if (!scubaSeen) {
        scubaSeen = true;
        P.meta3d = { ...(P.meta3d ?? {}), scubaSeen: 1 };
        save();
        toast("🤿 Scuba gear on! Down here your tank does the breathing: dive as deep as you like.", { ms: 5200 });
      }
    }
    const hv = Math.hypot(player.vel.x, player.vel.z);
    if (hv > 0.6) heading += Math.atan2(Math.sin(Math.atan2(player.vel.x, player.vel.z) - heading), Math.cos(Math.atan2(player.vel.x, player.vel.z) - heading)) * Math.min(1, dt * 4);
    else heading += Math.atan2(Math.sin(player.yaw - heading), Math.cos(player.yaw - heading)) * Math.min(1, dt * 1.5);
    // (by a jet ski you're about to ride it: the dolphins don't come and ask; on one they never come, and keep clear)
    const events = help.step(dt, { swimming: inWater, off: deep.offAt(pp.x, pp.z), ski: inWater && bumps ? skiGap(bumps.all(), pp.x, pp.z) : Infinity });
    meC.set(pp.x, pp.y + SWIM.centre, pp.z);
    creatures.update(dt, t, { reduced, under, help, events, me: meC, heading, swimming: inWater, depth: swim.depth });
    reefs.update(dt, t, { under, me: meC, reduced });
    treasure?.update(dt, t, { under, me: meC });
    wrecks.update({ under, me: meC });
    lilies.update(dt, t, reduced);
    torch.update(dt, { under, depth: swim.depth, swimming: inWater });
    dolphinHud.update(events);
    drawHud(reduced);
    // the avatar: under, its flame goes small (a rocket can't burn under water) and its blob shadow goes
    const mo = avatar.motion;
    mo.swim = player.state.swim ?? 0;
    mo.swimPitch = player.state.swimPitch ?? 0;
  }

  Object.assign(api, {
    group,
    swim,
    sealife,
    surfaceAt,
    seabedAt: bedAt,
    rockAt,
    fieldMin,
    shoreAt,
    splash,
    ripple,
    bubbles,
    update,
    WATER_Y,
    /** A sea NPC's spot (npcs.js asks): in the water off its home place's shore, at its own depth. */
    seaPost: (n) => sealife.seaPost(n),
    /** Moves a sea NPC round its spot every frame (npcs.js asks); facing: it's looking at you, only bobbing. Returns its clip. */
    npcMove: (n, dt, t, facing) => sealife.npcMove(n, dt, t, facing),
    /** Where to warp to talk to a sea NPC: in the water in front of it. */
    spotNear: (n) => sealife.spotNear(n),
    /** A spot in the water near you (or near the Launchpad) for "Dive in": { x, y, z, ry }. */
    diveSpot() {
      const p = player.pos;
      let best = null;
      for (let k = 0; k < 400 && !best; k++) {
        const a = k * 2.399963, d = 8 + Math.sqrt(k) * 3;
        const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
        const f = fieldMin(x, z);
        if (f > 5 && f < 30 && !layout.bridges.some((br) => segDist(x, z, br.ax, br.az, br.bx, br.bz) < br.width + 3)) best = { x, z };
      }
      best ??= { x: layout.launchpad.x, z: layout.launchpad.z + 80 };
      return { x: best.x, y: WATER_Y - 1.0, z: best.z, ry: Math.atan2(p.x - best.x, p.z - best.z) };
    },
    /** The deep (sea/deep.js): offAt, kAt, bedAt, depthAt. */
    deep,
    creatures,
    reefs,
    scuba,
    torch,
    wrecks,
    lilies,
    /** The dolphins that help (sea/dolphins.js): call, dismiss, accept, decline; offers on or off (saved). */
    dolphins: {
      help,
      call: callDolphins,
      dismiss: () => help.dismiss(),
      get offers() {
        return P.meta3d?.dolphins !== "off";
      },
      set offers(v) {
        P.meta3d = { ...(P.meta3d ?? {}), dolphins: v ? "ask" : "off" };
        save();
      },
    },
    /** The surf (surf/index.js): its patch of breaking sea, and its height added to the water's everywhere (fn(x, z)). */
    surfPatch,
    extraHeight: (fn) => (extraH = fn),
    /** × the small ripples (weather/index.js: a storm's chop, a foggy calm); the waves themselves never change. */
    setChop(k) {
      chopK = Math.max(0.3, Math.min(2.2, k));
      U.uDetail.value = TIER[tierNow || 3].detail * chopK;
    },
    /** Where the shore break isn't (fn(x, z) → true: a surf break's own surf is there: surf/index.js). */
    breakerOff: (fn) => (breakerOff = fn),
    stats: () => ({ tier: tierNow, under: underNow, swimming: swim.swimming, breath: Math.round(swim.breath * 100) / 100, depth: Math.round(swim.depth * 10) / 10, waves: nWaves, amp: ampK, sea: sealife.stats(), scuba: scuba.on, dolphins: help.state, speedK: help.speedK, deep: creatures.stats(), reefs: reefs.stats(), lilies: lilies.stats() }),
  });
  Object.defineProperties(api, {
    /** The surf patch's footprint (surf/index.js sets it): { a, b } as the uniforms uCutA, uCutB. */
    cut: { get: () => ({ a: U.uCutA.value, b: U.uCutB.value }), enumerable: false },
    /** True while the camera is under the water. */
    under: { get: () => underNow, enumerable: true },
    swimming: { get: () => swim.swimming, enumerable: true },
  });
  yield;
  group.visible = true;
  if (!SEE.room) captureSky();
  // the Menu's "🌊 The Sea" (three clicks to the water and the sea folk)
  import("./seapanel.js").then((m) => (api.panel = m.registerSeaPanel(window.meta, api))).catch((e) => console.error("the sea's Menu entry could not load", e));
  return api;
}
