// The clouds (UNIVERSE.md §4 "Clouds"): soft cumulus drifting over the islands at three heights, the same
// on every screen (cloudsky.js: their shapes from sky.json's seed, their places from the UTC clock, which this
// file nudges to the server's when the device's is off), lit by the player's own sun (daynight.js): white and
// bright by day with a silver lining toward the sun, gold and rose undersides at dawn and dusk, dim lilac
// under the moon with the islands' neon on their bellies at night.
//
// A cloud is a heap of puffs: billboards of a fluffy cauliflower sprite (four of them, made here: a union of
// spheres with wispy edges, its own lumpy normals and thickness), each lit by a normal that blends the sprite's
// bumps with the cloud's own roundness (so the side away from the sun is in the cloud's shadow), with a flat soft
// base. All the puffs are one instanced draw call, sorted back to front each frame; puffs fade near the camera
// (no white wall when you're in one), part round the race's ring, a star you're after and the launch pads'
// columns, and step aside when they would hide you from the camera.
//
// They're trampolines: player.js asks hooks.cloud whether a fall crossed a cloud's top and bounces you
// (cloudsky.js bounceSpeed); here the cloud dents under you and springs back, a ring of mist puffs out, a soft
// boing plays. Others' bounces dent the cloud too. Low quality thins the puffs and draws only the near clouds.
//
//   const clouds = createClouds({ meta, sky, dn });  clouds.update(dt, t, reduced);  meta.clouds
import { seeing } from "../vr/see.js";
import * as THREE from "three";
import { P, save } from "../state.js";
import { toast } from "../ui.js";
import { bounceSpeed, cloudsOf, puffsOf, rng } from "./cloudsky.js";
import { Chip } from "./sounds.js";
import { smooth } from "../helpers.js";

const RAD = Math.PI / 180;
const MIST = 40; // mist puffs in flight at most
const F = 12; // floats a puff: centre xyz, radius; the cloud's normal xyz, its shade; sprite, alpha, turn, base y

// the boing: a soft rising sweep over a breath of mist, higher and fuller the harder you came down
Chip.define("cloudBoing", (c, o, { k = 0.5, gain = 1 } = {}) => {
  Chip.voice(c, o, { type: "sine", f0: 130 + k * 70, f1: 380 + k * 520, d: 0.3 + k * 0.1, g: 0.075 * gain });
  Chip.voice(c, o, { type: "triangle", f0: 260 + k * 140, f1: 780 + k * 900, at: 0.025, d: 0.22, g: 0.022 * gain });
  Chip.noise(c, o, { d: 0.3, g: 0.016 * gain, hp: 380 });
});
// through a cloud on the wing: a soft hush
Chip.define("cloudHush", (c, o) => Chip.noise(c, o, { d: 0.55, g: 0.02, hp: 520 }));

// --- the puff sprite: four fluffy heaps in a 2 × 2 atlas (rg the normal, b the thickness, a the density) ---------------
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, s) => vnoise(x, y, s) * 0.55 + vnoise(x * 2.1, y * 2.1, s + 7) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 13) * 0.15;

export function puffAtlas(size = 128) {
  const N = size * 2;
  const data = new Uint8Array(N * N * 4);
  const r = rng(4242);
  const H = new Float32Array(size * size), Hb = new Float32Array(size * size), Hw = new Float32Array(size * size), Hs = new Float32Array(size * size), tmp = new Float32Array(size * size);
  // a separable box blur of radius k (clamped at the edges)
  const blur = (src, dst, n, k) => {
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let d = -k; d <= k; d++) s += src[j * n + Math.max(0, Math.min(n - 1, i + d))];
        tmp[j * n + i] = s / (2 * k + 1);
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let d = -k; d <= k; d++) s += tmp[Math.max(0, Math.min(n - 1, j + d)) * n + i];
        dst[j * n + i] = s / (2 * k + 1);
      }
  };
  for (let v = 0; v < 4; v++) {
    // a heap of spheres in the unit disc: a big body low in the middle, smaller ones round it and over it
    // a few mid-sized lobes low in the middle (no one big round body: a puff's outline is never a circle), and many
    // small ones round and over them: the cauliflower
    const blobs = [];
    const nm = 4 + Math.floor(r() * 3);
    for (let i = 0; i < nm; i++) {
      const a = (i / nm) * Math.PI * 2 + r() * 0.8, d = 0.12 + r() * 0.2;
      blobs.push([Math.cos(a) * d * 1.2, Math.sin(a) * d * 0.7 - 0.08, 0.3 + r() * 0.12]);
    }
    const nb = 20 + Math.floor(r() * 10);
    for (let i = 0; i < nb; i++) {
      const a = r() * Math.PI * 2, d = 0.3 + r() * 0.42;
      const br = (0.08 + r() * 0.15) * (1.2 - d * 0.6);
      blobs.push([Math.cos(a) * d * 0.95, Math.sin(a) * d * 0.8 + 0.06, Math.min(br, 0.88 - d)]);
    }
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = ((i + 0.5) / size) * 2 - 1, y = ((j + 0.5) / size) * 2 - 1;
        let h = 0;
        for (const b of blobs) {
          const q = b[2] * b[2] - (x - b[0]) ** 2 - (y - b[1]) ** 2;
          if (q > 0) h = Math.max(h, Math.sqrt(q));
        }
        // little cauliflower bumps on the heap, stronger toward its rim
        if (h > 0) h += (fbm(x * 6 + v * 3.1, y * 6, v + 1) - 0.5) * 0.09 * (1 - Math.min(1, h / 0.6) * 0.5);
        H[j * size + i] = Math.max(0, h);
      }
    // a soft blur (the heap), and a wide one (its broad shape): the normals come mostly from the lumps on it, so a
    // puff shades as part of its cloud, not as a ball of its own
    blur(H, Hb, size, 1);
    blur(Hb, Hw, size, 9);
    blur(Hb, Hs, size, 4);
    const ox = (v % 2) * size, oy = Math.floor(v / 2) * size;
    const k = size / 2;
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const h = Hb[j * size + i];
        const x = ((i + 0.5) / size) * 2 - 1, y = ((j + 0.5) / size) * 2 - 1;
        const G = (ii, jj) => {
          const q = Math.max(0, Math.min(size - 1, jj)) * size + Math.max(0, Math.min(size - 1, ii));
          return Hb[q] * 0.35 + (Hb[q] - Hw[q]) * 1.4;
        };
        const hx = (G(i + 1, j) - G(i - 1, j)) * 0.5 * k;
        const hy = (G(i, j + 1) - G(i, j - 1)) * 0.5 * k;
        let nx = -hx * 0.6, ny = -hy * 0.6, nz = 1;
        const l = Math.hypot(nx, ny, nz);
        nx /= l;
        ny /= l;
        // wispy edges: the density thins out over the heap's rim, frayed by noise; nothing near the cell's border
        // its density: from the blurred heap (soft edges, never a hard ring where two puffs overlap), frayed by noise
        const hs = Hs[j * size + i];
        const wisp = (fbm(x * 3.2 + v * 5.7, y * 3.2, v + 31) - 0.5) * 0.2;
        const rim = 1 - smooth(0.78, 0.97, Math.hypot(x, y));
        const a = smooth(0.0, 0.3, hs + wisp) * rim * (0.72 + 0.28 * smooth(0.1, 0.4, h));
        const o = ((oy + j) * N + ox + i) * 4;
        data[o] = Math.round((nx * 0.5 + 0.5) * 255);
        data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round(Math.min(1, h / 0.6) * 255);
        data[o + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
      }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.name = "cloudPuffs";
  tex.needsUpdate = true;
  return tex;
}

// --- the sprites' shader ----------------------------------------------------------------------------------------------
const vert = /* glsl */ `
  attribute vec4 aP;  // centre (world), radius
  attribute vec4 aN;  // the cloud's own normal there, the shade (ambient occlusion)
  attribute vec4 aM;  // sprite (0..3), alpha, turn (rad), the cloud's base (world y)
  varying vec2 vUv;
  varying vec2 vQ;
  varying vec4 vN;
  varying vec4 vM;
  varying vec3 vWorld;
  varying float vR;
  #include <fog_pars_vertex>
  void main() {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float R = aP.w * 1.32;
    vec3 world = aP.xyz + (right * position.x + up * position.y) * R;
    float c = cos(aM.z), s = sin(aM.z);
    vQ = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
    vec2 cell = vec2(mod(aM.x, 2.0), floor(aM.x / 2.0)) * 0.5;
    vUv = cell + (vQ * 0.5 + 0.5) * 0.5;
    vN = aN;
    vM = aM;
    vWorld = world;
    vR = aP.w;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const frag = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec3 uSunDir, uSunCol, uAmbTop, uAmbBot, uGlow;
  uniform float uLining;
  varying vec2 vUv;
  varying vec2 vQ;
  varying vec4 vN;
  varying vec4 vM;
  varying vec3 vWorld;
  varying float vR;
  #include <fog_pars_fragment>
  void main() {
    if (dot(vQ, vQ) > 0.97) discard;
    vec4 tx = texture2D(uTex, vUv);
    float a = tx.a * vM.y;
    // a flat, soft base
    a *= smoothstep(vM.w - 0.4, vM.w + vR * 0.45, vWorld.y);
    if (a < 0.003) discard;
    // the sprite's lumps, turned back to the screen's frame, then into the world
    vec2 tn = tx.rg * 2.0 - 1.0;
    float c = cos(vM.z), s = sin(vM.z);
    tn = vec2(c * tn.x + s * tn.y, -s * tn.x + c * tn.y);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 back = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    vec3 np = normalize(right * tn.x + up * tn.y + back * sqrt(max(0.0, 1.0 - dot(tn, tn))));
    vec3 n = normalize(mix(vN.xyz, np, 0.38));
    float ao = vN.w * mix(0.82, 1.0, tx.b);
    // the sun (or the moon): soft wrapped light, and the cloud's own shadow on the side away from it
    float ndl = dot(n, uSunDir);
    float diff = pow(clamp(ndl * 0.5 + 0.5, 0.0, 1.0), 1.5);
    float self = clamp(dot(vN.xyz, uSunDir) * 0.55 + 0.62, 0.22, 1.0);
    vec3 col = uSunCol * diff * self * ao;
    // the sky above and the world below
    col += mix(uAmbBot, uAmbTop, n.y * 0.5 + 0.5) * mix(0.62, 1.0, ao);
    // looking toward the sun: the thin edges round the cloud glow (the silver lining), the whole heap a little
    vec3 V = normalize(vWorld - cameraPosition);
    float fwd = pow(max(dot(V, uSunDir), 0.0), 7.0);
    float sil = 1.0 - abs(dot(vN.xyz, V)); // (only round the cloud's own outline, not every puff's)
    col += uSunCol * fwd * (1.0 - smoothstep(0.1, 0.8, tx.a)) * uLining * sil * sil + uSunCol * fwd * 0.22;
    // the islands' neon on its belly at night
    col += uGlow * clamp(-n.y * 0.8 + 0.25, 0.0, 1.0) * (1.0 - ao * 0.5);
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      col = mix(col, fogColor, fogF);
      a *= 1.0 - 0.75 * fogF;
    #endif
    gl_FragColor = vec4(col, a);
  }`;

/**
 * @param o.meta  the world's API
 * @param o.sky   skyworld.js loadSky() ({ doc, … }); without `doc.clouds` there are none (null)
 * @param o.dn    daynight.js (its state lights the clouds)
 */
export function createClouds({ meta, sky, dn }) {
  const C = cloudsOf(sky.doc);
  if (!C) return null;
  const { scene, camera, engine: eng, player, bus } = meta;

  // --- the clock: the device's, nudged to the server's when it's more than a second off -------------------------------
  let skew = 0;
  (async () => {
    try {
      const t0 = Date.now();
      const res = await fetch("/meta/sky.json", { method: "HEAD", cache: "no-store" });
      const t1 = Date.now();
      const d = Date.parse(res.headers.get("date") ?? "");
      if (Number.isFinite(d)) {
        const off = d + 500 - (t0 + t1) / 2; // the header counts whole seconds
        if (Math.abs(off) > 1200) skew = off;
      }
    } catch {}
  })();
  const api0 = { shift: 0 };
  const now = () => (Date.now() + skew + api0.shift) / 1000;
  let placedAt = -1;
  const place = () => {
    const t = now();
    if (Math.abs(t - placedAt) > 0.008) C.place((placedAt = t));
  };

  // --- the puffs ------------------------------------------------------------------------------------------------------
  const clouds = C.list.map((c, i) => ({ c, i, puffs: puffsOf(c), out: 0, sq: { on: false, x: 0, z: 0, amp: 0, t0: 0 }, through: false }));
  for (const k of clouds) k.out = k.puffs.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.z)), 0); // (m from its middle to its outermost puff's)
  const total = clouds.reduce((n, k) => n + k.puffs.length, 0);
  const cap = total + MIST;
  const buf = new Float32Array(cap * F);
  const ib = new THREE.InstancedInterleavedBuffer(buf, F).setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  geo.setAttribute("aP", new THREE.InterleavedBufferAttribute(ib, 4, 0));
  geo.setAttribute("aN", new THREE.InterleavedBufferAttribute(ib, 4, 4));
  geo.setAttribute("aM", new THREE.InterleavedBufferAttribute(ib, 4, 8));
  geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const U = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTex: { value: null },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color(1, 1, 1) },
      uAmbTop: { value: new THREE.Color(0.5, 0.55, 0.7) },
      uAmbBot: { value: new THREE.Color(0.3, 0.3, 0.35) },
      uGlow: { value: new THREE.Color(0, 0, 0) },
      uLining: { value: 1.2 },
    },
  ]);
  U.uTex.value = puffAtlas(128);
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, fog: true });
  mat.name = "clouds";
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "clouds";
  mesh.frustumCulled = false;
  mesh.renderOrder = -0.5; // after the sea (it writes depth: a cloud over the water stays in front), before the other see-through things (nearer, as a rule)
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  // --- every frame: light, place, fade, sort ----------------------------------------------------------------------------
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sph = new THREE.Sphere();
  const fwd = new THREE.Vector3(), tmpC = new THREE.Color(), hue = new THREE.Color();
  const key = new Float32Array(cap), order = new Int32Array(cap), src = new Float32Array(cap * F);
  const mist = Array.from({ length: MIST }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 1, life: 0, max: 1, sprite: 0, turn: 0, spin: 0 }));
  // what the clouds keep clear of: you (from the camera), the race's ring, the star you're nearest
  const clear = [
    { on: false, x: 0, y: 0, z: 0, r: 0, hole: 0, min: 0.15 },
    { on: false, x: 0, y: 0, z: 0, r: 0, hole: 0, min: 0.3 },
    { on: false, x: 0, y: 0, z: 0, r: 0, hole: 0, min: 0.35 },
  ];
  const stat = { clouds: 0, puffs: 0, mist: 0, ms: 0, skew: 0, layers: {}, dents: 0, others: 0, through: 0 };
  let lastT = 0;
  // the player's weather (weather/index.js): dark greys them (darkest underneath), flash lights them from inside, grow
  // puffs them up under a heavy sky. Only how they look: where they are and how they bounce never change.
  const tone = { dark: 0, flash: 0, grow: 1 };
  const greyC = new THREE.Color(0.5, 0.52, 0.58);

  function light() {
    const st = dn.state;
    const deg = st.alt / RAD;
    // the sun lights them until it's well under the horizon (high clouds catch it after sunset), then the moon
    const sunK = smooth(-9, -1, deg);
    U.uSunDir.value.copy(st.keyDir).lerp(st.sunDir, sunK).normalize();
    hue.copy(st.keyCol);
    const m = Math.max(hue.r, hue.g, hue.b, 1e-3);
    hue.multiplyScalar(1 / m);
    // low sun: warmer and rosier on the clouds than on the ground
    tmpC.setRGB(1.0, 0.45, 0.42);
    hue.lerp(tmpC, smooth(12, -4, deg) * 0.7 * sunK);
    // (kept under the bloom's threshold: a white cloud is lit, not glowing)
    const sunI = sunK * (0.92 + 0.08 * smooth(4, 20, deg)) * (0.75 + 0.25 * smooth(-6, 2, deg));
    const moonI = (1 - sunK) * 0.2;
    U.uSunCol.value.copy(hue).multiplyScalar(sunI + moonI);
    // the sky's light from above, the world's from below (the day's ground bounce, the night's dark sea)
    // (less of it while the sun is low: a sunset cloud is lit gold on one side, deep rose and violet on the other)
    U.uAmbTop.value.copy(st.skyAmb).multiplyScalar(0.36).lerp(st.zenith, 0.15).multiplyScalar(0.62 + 0.38 * st.day);
    U.uAmbBot.value.copy(st.groundAmb).multiplyScalar(0.7).lerp(st.horizon, 0.32).multiplyScalar(0.7 + 0.3 * st.day);
    U.uGlow.value.setRGB(0.42, 0.1, 0.5).multiplyScalar(0.28 * st.night * (1 - st.space));
    U.uLining.value = 0.9 + 0.8 * st.day;
    const dk = tone.dark, fl = tone.flash;
    if (dk > 0.001 || fl > 0.001) {
      U.uSunCol.value.multiplyScalar(1 - 0.72 * dk);
      U.uLining.value *= 1 - 0.9 * dk;
      U.uAmbTop.value.lerp(greyC, dk * 0.5).multiplyScalar(1 - 0.4 * dk);
      U.uAmbBot.value.lerp(greyC, dk * 0.4).multiplyScalar(1 - 0.68 * dk);
      // lightning inside the cloud: a cold white bloom through it
      if (fl > 0.001) U.uAmbTop.value.addScalar(fl * 1.4), U.uAmbBot.value.addScalar(fl * 1.1);
    }
  }

  function targets() {
    const p = player.pos;
    Object.assign(clear[0], { on: true, x: p.x, y: p.y + 0.9, z: p.z, r: 1.6, hole: 0 });
    const ring = meta.rings?.ring;
    const R = clear[1];
    R.on = Boolean(ring);
    if (ring) Object.assign(R, { x: ring.p[0], y: ring.p[1], z: ring.p[2], r: ring.r + 2.5, hole: ring.r + 7 });
    const S = clear[2];
    S.on = false;
    let bd = 260;
    for (const s of meta.space?.stars ?? []) {
      if (s.got) continue;
      const d = Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z);
      if (d < bd) (bd = d), Object.assign(S, { on: true, x: s.x, y: s.y, z: s.z, r: 5, hole: 6 });
    }
  }

  /** How much of puff (x, y, z, r) to keep, so the camera sees you, the ring and the star through the cloud. */
  function keep(x, y, z, r, cx, cy, cz) {
    let k = 1;
    for (const T of clear) {
      if (!T.on) continue;
      const tx = T.x - x, ty = T.y - y, tz = T.z - z;
      const d0 = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (T.hole && d0 < r + T.hole) k *= smooth(r * 0.4 + T.hole * 0.6, r + T.hole, d0);
      // on the line from the camera to it?
      const lx = T.x - cx, ly = T.y - cy, lz = T.z - cz, ll = lx * lx + ly * ly + lz * lz;
      if (ll < 1) continue;
      const s = ((x - cx) * lx + (y - cy) * ly + (z - cz) * lz) / ll;
      if (s <= 0 || s >= 1) continue;
      const qx = cx + lx * s - x, qy = cy + ly * s - y, qz = cz + lz * s - z;
      const dl = Math.sqrt(qx * qx + qy * qy + qz * qz);
      // (only the puffs right on the line: a window onto it, not a hole through the whole cloud)
      if (dl < r * 0.6 + T.r) k *= T.min + (1 - T.min) * smooth(r * 0.15 + T.r * 0.5, r * 0.6 + T.r, dl);
    }
    return k;
  }

  function update(dt, t, reduced) {
    const t0 = performance.now();
    place();
    light();
    targets();
    const tier = eng.tier;
    const keepRank = tier >= 3 ? 1.01 : tier === 2 ? 0.78 : 0.48;
    const grow = (tier >= 3 ? 1 : tier === 2 ? 1.06 : 1.16) * tone.grow;
    const fog = scene.fog;
    const dens = fog?.density ?? 0;
    const far = tier >= 2 ? 2400 : 1100;
    const maxD = Math.min(far, dens > 0 ? 2.3 / dens : far);
    const view = seeing(camera);
    view.updateMatrixWorld();
    pv.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    camera.getWorldDirection(fwd);
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    let n = 0;
    stat.clouds = 0;
    for (const L in stat.layers) stat.layers[L] = 0;
    const breathe = reduced ? 0 : 1;
    for (const k of clouds) {
      const c = k.c;
      if (c.k <= 0.01) continue;
      const dx = c.x - cx, dz = c.z - cz;
      const dc = Math.hypot(dx, c.y + c.hMax * 0.5 - cy, dz);
      if (dc - c.rx > maxD) continue;
      sph.center.set(c.x, c.y + c.hMax * 0.5, c.z);
      sph.radius = Math.max(c.rx, c.rz, c.hMax) * 1.25;
      if (!frustum.intersectsSphere(sph)) continue;
      stat.clouds++;
      stat.layers[c.layer] = (stat.layers[c.layer] ?? 0) + 1;
      // the dent of a bounce: down under the feet, a little out round them, then a wobble back
      const sq = k.sq;
      let sqA = 0;
      if (sq.on) {
        const age = t - sq.t0;
        if (age > 2.4) sq.on = false;
        else sqA = sq.amp * Math.exp(-age * 3.2) * Math.cos(age * 12.5);
      }
      const sqR = Math.max(c.rx, c.rz) * 0.55, free = sqA === 0 && C.padFree(c.x, c.z, k.out);
      // far clouds are small on screen: their smaller puffs go first (the rest a little bigger)
      const lod = dc > 650 ? 0.55 : dc > 380 ? 0.78 : 1, keepHere = keepRank * lod, growHere = grow * (lod < 1 ? 1.08 : 1);
      for (let i = 0; i < k.puffs.length; i++) {
        const p = k.puffs[i];
        if (p.rank > keepHere) continue;
        let x = c.x + p.x, y = c.y + p.y, z = c.z + p.z;
        let r = p.r * growHere * (1 + 0.035 * breathe * Math.sin(t * 0.21 + p.turn * 3));
        if (sqA !== 0) {
          const ex = p.x - sq.x, ez = p.z - sq.z, d = Math.hypot(ex, ez);
          const w = Math.exp(-((d / sqR) ** 2)) * (0.35 + 0.65 * (p.y / c.hMax));
          y -= sqA * w;
          if (d > 0.01) (x += (ex / d) * sqA * w * 0.3), (z += (ez / d) * sqA * w * 0.3);
          r *= 1 + Math.abs(sqA) * w * 0.04;
        }
        const ddx = x - cx, ddy = y - cy, ddz = z - cz;
        const depth = ddx * fwd.x + ddy * fwd.y + ddz * fwd.z;
        if (depth < -r * 1.4) continue;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
        // near the camera a puff thins away (inside a cloud you see out of it); far ones go with the fog
        let a = c.k * (free ? 1 : C.padClear(x, z)) * smooth(r * 0.55, r * 1.7, dist);
        if (a < 0.01) continue;
        a *= keep(x, y, z, r, cx, cy, cz);
        if (a < 0.01) continue;
        const o = n * F;
        src[o] = x;
        src[o + 1] = y;
        src[o + 2] = z;
        src[o + 3] = r;
        src[o + 4] = p.nx;
        src[o + 5] = p.ny;
        src[o + 6] = p.nz;
        src[o + 7] = p.ao;
        src[o + 8] = p.sprite;
        src[o + 9] = a;
        src[o + 10] = p.turn;
        src[o + 11] = c.y - sqA * 0.25;
        key[n] = depth;
        order[n] = n;
        n++;
      }
    }
    // the mist: puffs of a bounce, swelling and fading as they drift out
    stat.mist = 0;
    for (const m of mist) {
      if (!m.on) continue;
      m.life -= dt;
      if (m.life <= 0) {
        m.on = false;
        continue;
      }
      stat.mist++;
      const drag = Math.exp(-dt * 2.4);
      m.vx *= drag;
      m.vy = m.vy * drag - dt * 0.4;
      m.vz *= drag;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      const k = m.life / m.max;
      const r = m.r * (1.6 - 0.6 * k);
      const ddx = m.x - cx, ddy = m.y - cy, ddz = m.z - cz;
      const dist = Math.hypot(ddx, ddy, ddz);
      const a = 0.7 * k * k * smooth(r * 0.4, r * 1.4, dist);
      if (a < 0.01) continue;
      const o = n * F;
      src[o] = m.x;
      src[o + 1] = m.y;
      src[o + 2] = m.z;
      src[o + 3] = r;
      src[o + 4] = 0;
      src[o + 5] = 1;
      src[o + 6] = 0;
      src[o + 7] = 0.95;
      src[o + 8] = m.sprite;
      src[o + 9] = a;
      src[o + 10] = m.turn + m.spin * (m.max - m.life);
      src[o + 11] = -1e5;
      key[n] = ddx * fwd.x + ddy * fwd.y + ddz * fwd.z;
      order[n] = n;
      n++;
    }
    // back to front
    const ord = order.subarray(0, n);
    ord.sort((a, b) => key[b] - key[a]);
    for (let i = 0; i < n; i++) {
      const s = ord[i] * F, o = i * F;
      for (let f = 0; f < F; f++) buf[o + f] = src[s + f];
    }
    geo.instanceCount = n;
    mesh.visible = n > 0;
    ib.clearUpdateRanges();
    if (n) {
      ib.addUpdateRange(0, n * F);
      ib.needsUpdate = true;
    }
    stat.puffs = n;
    lastT = t;
    stat.ms = stat.ms * 0.9 + (performance.now() - t0) * 0.1;
    stat.skew = skew;
    watchOthers(dt, t);
    flyThrough(t);
  }

  // --- bouncing -----------------------------------------------------------------------------------------------------------
  const hitOut = { c: null, top: 0 };
  const hitRet = { id: "", top: 0 };
  player.hooks.cloud = (x, z, y0, y1) => {
    place();
    const h = C.hit(x, z, y0, y1, hitOut);
    if (!h) return null;
    hitRet.id = h.c.id;
    hitRet.top = h.top;
    return hitRet;
  };
  player.hooks.cloudBelow = (x, z, y) => {
    place();
    return C.below(x, z, y);
  };
  // (never up through the edge of space: the world's shard would change under you on every bounce)
  const roof = (sky.doc.space ?? 250) - 4;
  player.hooks.bounce = (fallH, held, pound, top) => bounceSpeed(C.bounce, fallH, held, pound, 26, roof - top);

  let nextMist = 0;
  function puffMist(x, y, z, k, n) {
    if (meta.engine.tier < 2) n = Math.ceil(n * 0.6);
    for (let i = 0; i < n; i++) {
      const m = mist[nextMist];
      nextMist = (nextMist + 1) % MIST;
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5, sp = 2 + k * 5 + Math.random() * 2;
      Object.assign(m, { on: true, x: x + Math.cos(a) * 0.6, y: y + 0.2 + Math.random() * 0.4, z: z + Math.sin(a) * 0.6, vx: Math.cos(a) * sp, vy: 0.8 + Math.random() * 1.5 + k * 1.5, vz: Math.sin(a) * sp, r: 0.9 + k * 1.1 + Math.random() * 0.5, life: 1.1 + k * 0.6, max: 1.1 + k * 0.6, sprite: Math.floor(Math.random() * 4), turn: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.8 });
    }
  }
  function dent(id, x, z, k, t) {
    const cl = clouds.find((q) => q.c.id === id);
    if (!cl) return;
    const sq = cl.sq;
    Object.assign(sq, { on: true, x: x - cl.c.x, z: z - cl.c.z, amp: 0.7 + k * 2.6, t0: t });
    stat.dents++;
  }
  const offBounce = bus.on("cloudBounce", ({ cloud, top, v, held, pound, p }) => {
    const k = Math.min(1, v / C.bounce.max);
    const red = document.documentElement.classList.contains("motion-off");
    dent(cloud, p.x, p.z, Math.min(1, k + (pound ? 0.3 : 0)), lastT);
    if (!red) puffMist(p.x, top, p.z, k, 6 + Math.round(k * 8));
    Chip.play("cloudBoing", { k: Math.min(1, k + (held ? 0.15 : 0)) });
    meta.avatar?.squash?.(0.45 + k * 0.4);
    if (!P.meta3d?.cloudSeen) {
      P.meta3d = { ...(P.meta3d ?? {}), cloudSeen: 1 };
      save();
      const s = meta.controls?.state;
      toast(`☁️ Clouds are bouncy! Hold ${s?.touch ? "⤒" : s?.pad ? "A" : "Space"} as you land to go higher`, { ms: 5200 });
    }
  });

  // others bouncing: a fall that turns into a climb right over a cloud's top dents it, puffs and (near you) boings
  const seen = new Map();
  function watchOthers(dt, t) {
    if (!meta.entities?.each || dt <= 0) return;
    meta.entities.each((e) => {
      const q = e.root.position;
      let s = seen.get(e);
      if (!s) seen.set(e, (s = { y: q.y, vy: 0 }));
      const vy = (q.y - s.y) / dt;
      if (s.vy < -3 && vy > 3 && q.y > 30) {
        for (const k of clouds) {
          const c = k.c;
          if (Math.abs(q.x - c.x) > c.rx || Math.abs(q.z - c.z) > c.rz) continue;
          const top = C.topAt(c, q.x, q.z);
          if (top > -Infinity && Math.abs(q.y - top) < 3.5) {
            const kk = Math.min(1, Math.max(vy, -s.vy) / C.bounce.max);
            dent(c.id, q.x, q.z, kk, t);
            puffMist(q.x, top, q.z, kk, 5);
            stat.others++;
            Chip.play("cloudBoing", { k: kk, gain: 1, at: { x: q.x, y: top, z: q.z }, ref: 4, range: 45, id: "cloud", tap: false }); // (where they bounced: 3D sound)
            break;
          }
        }
      }
      s.vy = vy;
      s.y = q.y;
    });
    if (seen.size > 64) for (const e of seen.keys()) if (!e.root.parent) seen.delete(e);
  }
  // flying into a cloud: a hush and a swirl of mist
  function flyThrough(t) {
    const p = player.pos;
    for (const k of clouds) {
      const c = k.c;
      const inside = p.y > c.y && Math.abs(p.x - c.x) < c.rx && Math.abs(p.z - c.z) < c.rz && p.y < C.topAt(c, p.x, p.z) - 0.5;
      if (inside && !k.through && player.flying) {
        stat.through++;
        Chip.play("cloudHush");
        if (!document.documentElement.classList.contains("motion-off")) puffMist(p.x, p.y, p.z, 0.3, 5);
      }
      k.through = inside;
    }
  }

  const api = {
    sky: C,
    mesh,
    /** The UTC second the clouds stand at (this device's clock, nudged to the server's). */
    now,
    /** Seconds added to the clock (tests and photos: bring a cloud along). */
    get shift() {
      return api0.shift / 1000;
    },
    set shift(s) {
      api0.shift = s * 1000;
      placedAt = -1;
    },
    /** The clouds now: [{ id, layer, x, y, z, rx, rz, h, hMax, k }]. */
    list() {
      place();
      return C.list.map((c) => ({ id: c.id, layer: c.layer, x: c.x, y: c.y, z: c.z, rx: c.rx, rz: c.rz, h: c.h, hMax: c.hMax, k: c.k }));
    },
    /** The top of cloud `id` over (x, z) now (world y), or -Infinity. */
    topAt(id, x, z) {
      place();
      const c = C.list.find((q) => q.id === id);
      return c ? C.topAt(c, x, z) : -Infinity;
    },
    update,
    /** The player's weather on the clouds (weather/index.js): { dark 0..1, flash 0..1, grow × the puffs }. */
    tone,
    /** A ring of n mist puffs at (x, y, z), k 0..1 how hard (weather/quirks.js). */
    mist(x, y, z, k = 0.5, n = 8) {
      if (!document.documentElement.classList.contains("motion-off")) puffMist(x, y, z, k, n);
    },
    /** Dents cloud `id` under (x, z), k 0..2 how deep (a bounce's own dent is k ≤ 1). */
    dent: (id, x, z, k) => dent(id, x, z, k, lastT),
    stats: () => ({ ...stat, total, layers: { ...stat.layers } }),
    dispose() {
      offBounce();
      player.hooks.cloud = player.hooks.cloudBelow = player.hooks.bounce = null;
      scene.remove(mesh);
      geo.dispose();
      mat.dispose();
      U.uTex.value.dispose();
    },
  };
  if (typeof window !== "undefined") window.metaClouds = api;
  return api;
}
