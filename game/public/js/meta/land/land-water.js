// The Sendlands' water drawn as the Universe's sea is (ocean.js, its open water): a tiling normal map of summed sines for
// the chop (two scrolls, faded with distance; along a river it runs with the current, two phases blended so a bend
// never smears it), fresnel over the sky's reflection, the sun's glitter, the body deep or pale by how deep the water is
// over its bed, foam lapping at every shore and white water where a river runs quick, and the fog over it all. The
// reflection is a cube map caught every few seconds round the camera at the nearest water's level: the sky's own dome
// and, above the lowest tier, the whole land at 32 m (the far land's mesh, unlit and hazed), so the hills and the
// mountains stand in the lakes. A phone catches the sky alone, small.
//
// Inland water comes as water-shapes.js meshes (each vertex its shore distance, depth, current and colours); the sea is
// one sheet whose depth (and where the land cuts it) comes from the far land's grid as a texture.
//
//   const look = createWaterLook({ renderer, scene, camera, meta, farMesh, levelNear, phone })
//   look.material({ key, sea, chop, foam, refl, opacity, seaTex, seaBox, seaSlope })   → a ShaderMaterial
//   look.update(dt, tier)   every frame: the clock, the sun and the light, the reflection now and then
//   look.stats()            { captures, lastMs, envSize }
import * as THREE from "three";

const TIER = {
  3: { env: 128, every: 4, land: true, detail: 1 },
  2: { env: 64, every: 8, land: true, detail: 0.8 },
  1: { env: 32, every: 12, land: false, detail: 0.6 },
};
const SUN_COL = new THREE.Color("#ffd2a8");

/** The small chop: a tiling normal map of summed sines (RG the slopes, A a foam noise): ocean.js's recipe, at 128². */
function chopTexture(N = 128) {
  const data = new Uint8Array(N * N * 4);
  let seed = 9127;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sines = [];
  for (let i = 0; i < 22; i++) {
    let kx, kz;
    do { kx = Math.round((rnd() * 2 - 1) * 8); kz = Math.round((rnd() * 2 - 1) * 8); } while (!kx && !kz);
    sines.push({ kx, kz, a: 1 / Math.pow(Math.hypot(kx, kz), 1.3), ph: rnd() * Math.PI * 2 });
  }
  const fx = new Float32Array(N * N), fz = new Float32Array(N * N);
  let mx = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i / N) * Math.PI * 2, v = (j / N) * Math.PI * 2;
    let dx = 0, dz = 0;
    for (const s of sines) { const c = Math.cos(s.kx * u + s.kz * v + s.ph) * s.a; dx += c * s.kx; dz += c * s.kz; }
    fx[j * N + i] = -dx; fz[j * N + i] = -dz;
    mx = Math.max(mx, Math.abs(dx), Math.abs(dz));
  }
  const Gn = 16, grid = new Float32Array(Gn * Gn).map(() => rnd());
  const vn = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), tx = x - i, ty = y - j, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const g = (a, b) => grid[(((b % Gn) + Gn) % Gn) * Gn + (((a % Gn) + Gn) % Gn)];
    return (g(i, j) * (1 - sx) + g(i + 1, j) * sx) * (1 - sy) + (g(i, j + 1) * (1 - sx) + g(i + 1, j + 1) * sx) * sy;
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    data[k * 4] = Math.round((fx[k] / mx) * 127 + 128);
    data[k * 4 + 1] = Math.round((fz[k] / mx) * 127 + 128);
    data[k * 4 + 2] = 255;
    data[k * 4 + 3] = Math.round((vn((i / N) * Gn, (j / N) * Gn) * 0.65 + vn((i / N) * Gn * 2 + 3.1, (j / N) * Gn * 2 + 7.7) * 0.35) * 255);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */ `
  #ifndef SEA
  attribute vec3 shallow;
  attribute vec3 deep;
  attribute vec2 shore;
  attribute vec2 flow;
  #endif
  varying vec3 vW;
  varying vec3 vShallow;
  varying vec3 vDeep;
  varying vec2 vShore;
  varying vec2 vFlow;
  uniform vec4 uBend; // (a world that curves, seen from far up: its middle x, z, where it starts, how much; 0: flat)
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    #ifdef SEA
    float past = max(0.0, length(wp.xz - uBend.xy) - uBend.z); wp.y -= past * past * uBend.w;
    #endif
    vW = wp.xyz;
    #ifdef SEA
    vShallow = vec3(0.0); vDeep = vec3(0.0); vShore = vec2(30.0); vFlow = vec2(0.0);
    #else
    vShallow = shallow; vDeep = deep; vShore = shore; vFlow = flow;
    #endif
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const FRAG = /* glsl */ `
  uniform float uTime;
  uniform samplerCube uEnv;
  uniform float uEnvOn;
  uniform sampler2D uNorm;
  uniform vec3 uSun;
  uniform vec3 uSunCol;
  uniform vec3 uSkyLo;
  uniform vec3 uSkyHi;
  uniform float uOpen; // (1: a land with its own cinema light: swells to the horizon, the sky itself in the far water)
  uniform float uLight;
  uniform float uDetail;
  uniform float uChop;
  uniform float uFoamK;
  uniform float uRefl;
  uniform float uOpacity;
  #ifdef SEA
  uniform sampler2D uSeaTex;
  uniform vec4 uSeaBox;
  uniform float uSeaSlope;
  uniform vec3 uSeaShallow;
  uniform vec3 uSeaDeep;
  #endif
  varying vec3 vW;
  varying vec3 vShallow;
  varying vec3 vDeep;
  varying vec2 vShore;
  varying vec2 vFlow;
  #include <fog_pars_fragment>
  void main() {
    float shore = vShore.x, depth = vShore.y;
    vec3 shallowC = vShallow, deepC = vDeep;
    #ifdef SEA
    // the sea: where the land is it isn't drawn; its depth (and so its shore) from the far land's grid
    vec2 suv = (vW.xz - uSeaBox.xy) * uSeaBox.zw;
    float inBox = step(0.0, suv.x) * step(0.0, suv.y) * step(suv.x, 1.0) * step(suv.y, 1.0);
    vec2 sd = texture2D(uSeaTex, clamp(suv, 0.0, 1.0)).rg;
    if (inBox > 0.5 && sd.r < 0.5) discard;
    depth = mix(28.0, sd.g * 32.0 - 4.0, inBox);
    shore = depth / uSeaSlope;
    shallowC = uSeaShallow; deepC = uSeaDeep;
    #endif
    vec3 V = cameraPosition - vW;
    float dist = length(V);
    V /= dist;
    float det = uDetail * (1.0 - smoothstep(30.0, 230.0, dist));
    // the chop: two scrolls of the tiling normal map; a river's runs with its current (two phases, blended)
    vec2 uv = vW.xz * 0.11;
    vec4 t1;
    float fl = length(vFlow);
    if (fl > 0.05) {
      float p0 = fract(uTime * 0.22), p1 = fract(uTime * 0.22 + 0.5);
      vec2 f = vFlow * 0.11 * 4.5;
      t1 = mix(texture2D(uNorm, uv - f * p0), texture2D(uNorm, uv - f * p1 + 0.37), abs(p0 * 2.0 - 1.0));
    } else t1 = texture2D(uNorm, uv + uTime * vec2(0.021, 0.013));
    #ifdef DETAIL
    vec4 t2 = texture2D(uNorm, vW.xz * 0.043 - uTime * vec2(0.009, 0.016));
    #else
    vec4 t2 = t1.yxwz; // (a phone: one read of the chop, as ocean.js's lowest tier)
    #endif
    vec2 dn = (t1.xy * 2.0 - 1.0) + (t2.xy * 2.0 - 1.0) * 0.8;
    vec2 tilt = dn * 0.2 * det * uChop; float afar = 0.0, slick = 0.5;
    if (uOpen > 0.5) { // the swell under the chop, two sizes of it, each gone before it would shimmer; wind lying in patches on it
      vec4 t3 = texture2D(uNorm, vW.xz * 0.0127 + uTime * vec2(-0.0042, 0.0061)), t4 = texture2D(uNorm, vec2(0.8 * vW.x + 0.6 * vW.z, 0.8 * vW.z - 0.6 * vW.x) * 0.0031 + uTime * vec2(0.0013, -0.0011));
      tilt += (t3.xy * 2.0 - 1.0) * 0.085 * uChop * (1.0 - smoothstep(500.0, 1700.0, dist)) + (t4.xy * 2.0 - 1.0) * 0.05 * uChop * (1.0 - smoothstep(1800.0, 5200.0, dist));
      slick = t4.a * 0.65 + t3.a * 0.35; afar = smoothstep(60.0, 420.0, dist);
    }
    vec3 N = normalize(vec3(tilt.x, 1.0, tilt.y));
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
    float cosT = clamp(dot(N, V), 0.0, 1.0);
    float F = (0.02 + 0.98 * pow(1.0 - cosT, 5.0)) * uRefl;
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 refl = uEnvOn > 0.5 ? min(textureLod(uEnv, R, 0.5 + 2.5 * (1.0 - det)).rgb, vec3(24.0)) : mix(uSkyLo, uSkyHi, clamp(R.y * 1.6, 0.0, 1.0));
    if (uOpen > 0.5) { // (the caught picture stands round you: far water shows the open sky, rippled water a higher part of it)
      vec3 open = mix(uSkyLo, uSkyHi, smoothstep(0.02, 0.62, R.y + 0.16 * afar + 0.06 * (slick - 0.5)));
      refl = mix(refl, open, max(afar, smoothstep(12.0, 70.0, cameraPosition.y - vW.y)));
      F *= mix(1.0, 0.62 + 0.3 * slick, afar);
    }
    float deepK = smoothstep(0.2, 7.0, depth);
    vec3 body = mix(shallowC, deepC, deepK) * uLight * (1.0 + 0.22 * uOpen * (slick - 0.5));
    float rs = max(dot(R, uSun), 0.0);
    vec3 spec = uSunCol * (pow(rs, 900.0) * 5.0 + pow(rs, 60.0) * 0.12 + uOpen * afar * pow(rs, 90.0) * 0.5 * smoothstep(0.35, 0.8, slick)) * uRefl;
    if (uOpen > 0.5) spec = dot(spec, vec3(0.3, 0.5, 0.2)) * vec3(1.0, 0.97, 0.9); // (sunlight on water is white, not green)
    float bodyA = mix(0.66, 0.95, deepK) * uOpacity; // (the shallows are clearer: the bed shows through)
    vec3 col = refl * F + spec + body * bodyA * (1.0 - F);
    float a = 1.0 - (1.0 - bodyA) * (1.0 - F);
    // foam: lines lapping at the shore; white water where a river runs quick
    float lap = (1.0 - smoothstep(0.0, 2.4, shore + (foamN - 0.5) * 1.6)) * (0.5 + 0.5 * sin(shore * 3.1 - uTime * 1.7)); // (edges in order: the spec leaves a reversed smoothstep undefined)
    float quick = smoothstep(1.4, 3.0, fl) * smoothstep(0.55, 0.85, foamN) * 0.6;
    float foam = clamp(lap + quick, 0.0, 1.0) * smoothstep(0.45, 0.75, foamN + 0.12) * uFoamK;
    foam *= 1.0 - smoothstep(120.0, 420.0, dist);
    col = mix(col, vec3(0.83, 0.82, 0.92) * (0.35 + 0.65 * uLight), foam * 0.75);
    a = mix(a, 1.0, foam * 0.75);
    col = mix(col, fogC, fogF);
    a = mix(a, 1.0, fogF);
    gl_FragColor = vec4(max(col, vec3(0.0)), clamp(a, 0.0, 1.0));
  }`;

export function createWaterLook({ renderer, scene, camera, meta, farMesh = null, levelNear = () => 0, phone = false }) {
  const U = {
    uTime: { value: 0 },
    uEnv: { value: null },
    uEnvOn: { value: 0 },
    uNorm: { value: chopTexture() },
    uSun: { value: new THREE.Vector3(-0.4, 0.6, -0.7).normalize() },
    uSunCol: { value: SUN_COL.clone() },
    uSkyLo: { value: new THREE.Color("#9ab8e8") },
    uSkyHi: { value: new THREE.Color("#4a78d8") },
    uOpen: { value: 0 },
    uLight: { value: 1 },
    uDetail: { value: 1 },
    uBend: { value: new THREE.Vector4() },
  };
  const fogU = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const mats = [];
  /** A material of this look. sea: the sea sheet (seaTex: R where it's sea, G its depth (−4..28 m), seaBox, seaSlope). */
  function material({ key = "water", sea = false, chop = 1, foam = 1, refl = 1, opacity = 1, seaTex = null, seaBox = null, seaSlope = 0.09, shallow = "#0f6f86", deep = "#06123a" } = {}) {
    const own = { uChop: { value: chop }, uFoamK: { value: foam }, uRefl: { value: refl }, uOpacity: { value: opacity } };
    if (sea) Object.assign(own, { uSeaTex: { value: seaTex }, uSeaBox: { value: seaBox }, uSeaSlope: { value: seaSlope }, uSeaShallow: { value: new THREE.Color(shallow) }, uSeaDeep: { value: new THREE.Color(deep) } });
    const m = new THREE.ShaderMaterial({
      uniforms: { ...fogU, ...U, ...own },
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { ...(sea ? { SEA: 1 } : {}), ...(phone ? {} : { DETAIL: 1 }) },
      fog: true,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: true,
    });
    m.name = `LandWater-${key}`;
    mats.push(m);
    return m;
  }

  /* ---------- the reflection: the sky (and the land at 32 m) caught round the camera now and then ---------- */
  const rScene = new THREE.Scene();
  rScene.matrixWorldAutoUpdate = true;
  const ghostMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
  const ghost = farMesh ? new THREE.Mesh(farMesh.geometry, ghostMat) : null;
  if (ghost) {
    ghost.name = "land-far-reflected";
    ghost.frustumCulled = false;
    ghost.matrixAutoUpdate = false;
    rScene.add(ghost);
  }
  let rt = null, cube = null, envSize = 0, envT = 0, envX = 1e9, envZ = 1e9, dome = null;
  const domeAt = new THREE.Vector3();
  const stat = { captures: 0, lastMs: 0 };
  function capture(T) {
    const t0 = performance.now();
    if (envSize !== T.env) {
      rt?.dispose();
      rt = new THREE.WebGLCubeRenderTarget(T.env, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      cube = new THREE.CubeCamera(1, 9000, rt);
      envSize = T.env;
    }
    const cx = camera.position.x, cz = camera.position.z;
    cube.position.set(cx, levelNear(cx, cz) + 2, cz);
    cube.updateMatrixWorld();
    if (ghost) (ghost.visible = T.land), ghostMat.color.setScalar(U.uLight.value);
    rScene.fog = scene.fog;
    rScene.background = null;
    if (!dome?.parent) dome = scene.getObjectByName("sky-day") ?? null;
    const home = dome?.parent ?? null;
    if (dome) {
      domeAt.copy(dome.position);
      rScene.add(dome);
      dome.position.copy(cube.position);
      dome.updateMatrixWorld();
    } else rScene.background = scene.background ?? U.uSkyHi.value; // (a land with its own sky: engine/cinema.js)
    let ok = false;
    try { if (renderer) cube.update(renderer, rScene), (ok = true); } catch (e) { console.warn("land water: the reflection could not be caught", e); }
    if (dome) {
      (home ?? scene).add(dome);
      dome.position.copy(domeAt);
      dome.updateMatrixWorld();
    }
    if (ok) (U.uEnv.value = rt.texture), (U.uEnvOn.value = 1); // (until then: the sky's colours)
    envX = cx;
    envZ = cz;
    stat.captures++;
    stat.lastMs = +(performance.now() - t0).toFixed(2);
  }

  function update(dt, tier = 3) {
    const T = TIER[phone ? 1 : Math.max(1, Math.min(3, tier))] ?? TIER[1];
    U.uTime.value += dt;
    U.uDetail.value = T.detail;
    const st = meta?.daynight?.state ?? meta?.landSky; // (landSky: a land's own light, in the same words)
    if (st) {
      U.uOpen.value = st === meta?.landSky && !phone ? 1 : 0;
      U.uSun.value.copy(st.sunDir);
      U.uSunCol.value.copy(SUN_COL).multiplyScalar(Math.max(0, Math.min(1, (st.sunDir.y + 0.03) / 0.08)));
      U.uSkyLo.value.copy(st.horizon);
      U.uSkyHi.value.copy(st.zenith);
      if (st.bend) U.uBend.value.set(st.bend.x, st.bend.z, st.bend.from, st.bend.k);
      U.uLight.value = 0.32 + 0.68 * Math.max(0, Math.min(1, st.day ?? 1)) + 0.12 * (st.twilight ?? 0);
    }
    // the sky in the water now and then (at once at first, and soon after a long trip: a waystone, a flight)
    envT -= dt;
    if (envT <= 0 || Math.hypot(camera.position.x - envX, camera.position.z - envZ) > 600) {
      envT = T.every;
      capture(T);
    }
  }
  return {
    material,
    update,
    uniforms: U,
    stats: () => ({ ...stat, envSize }),
    dispose() {
      rt?.dispose(); // (the reflection's cube target: six faces and their mips)
      rt = cube = null;
      envSize = 0;
      U.uEnv.value = null;
      U.uEnvOn.value = 0;
      U.uNorm.value.dispose();
      ghostMat.dispose();
      if (ghost) rScene.remove(ghost); // (its geometry is the far land's: stream-land frees it)
      rScene.fog = rScene.background = dome = null; // (nothing of the old scene held)
      for (const m of mats) m.dispose();
      mats.length = 0;
    },
  };
}
