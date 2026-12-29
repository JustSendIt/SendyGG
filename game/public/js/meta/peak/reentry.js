// A fall from space in a ball of fire (UNIVERSE.md §4 "The Send Spire": re-entry): round anyone streaking down out of
// space, a plasma sheath stretched back along their fall (white-hot at the bow, yellow, orange, red at its skirt), a
// glow at the bow shock, heat shimmer round it, a trail of fire that cools to smoke behind, an orange light on
// everything near, and (yours) a roar. All of it scales with freefall.js heatOf(speed, height) and fades as you slow.
//
//   const fx = createReentry({ scene });  fx.update(dt, t, bodies, reduced)   bodies: [{ id, p, v, heat }] (Vector3s)
import * as THREE from "three";
import { SFX, audioCore } from "../../sfx.js";
import { SEE } from "../../vr/see.js";
import { pin as clamp } from "../../helpers.js";

const SHEATH_V = /* glsl */ `
  uniform float uTime, uHeat;
  varying vec3 vN; varying vec3 vV; varying vec3 vL;
  void main() {
    vL = position;
    // (tongues of it lick back along the fall: more toward its skirt)
    float back = clamp(0.5 - position.z * 0.5, 0.0, 1.0), a = atan(position.y, position.x);
    float lick = sin(a * 5.0 + uTime * 11.0) * 0.5 + sin(a * 9.0 - uTime * 17.0) * 0.3 + sin(a * 3.0 + uTime * 23.0) * 0.4;
    vec3 p = position * (1.0 + 0.10 * back * lick);
    p.z -= back * back * (0.35 + 0.35 * lick) * uHeat;
    vec4 w = modelViewMatrix * vec4(p, 1.0);
    vN = normalMatrix * normal;
    vV = -w.xyz; // (normalized per fragment, safely: never normalize() a zero)
    gl_Position = projectionMatrix * w;
  }`;
const SHEATH_F = /* glsl */ `
  uniform float uHeat, uTime, uShimmer;
  varying vec3 vN; varying vec3 vV; varying vec3 vL;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    // along the sheath: z = +1 the bow (ahead, into the fall), -1 its skirt trailing behind
    float along = clamp(vL.z * 0.5 + 0.5, 0.0, 1.0);
    // interpolated (and, under MSAA, extrapolated) vectors can make |dot| a hair over 1, and a NaN here is one bloom
    // spreads over the whole screen (the Holo Moon's black screen, ac23f0b): unit-length them safely, clamp the rest
    vec3 nn = vN * inversesqrt(max(dot(vN, vN), 1e-8)), vv = vV * inversesqrt(max(dot(vV, vV), 1e-8));
    // its edge is lost in the air: thin where you see it edge on, never a shell with a rim
    float face = clamp(abs(dot(nn, vv)), 0.0, 1.0), soft = smoothstep(0.04, 0.72, face), rim = soft * (1.0 - face);
    vec3 q = vec3(vL.xy * 2.6, vL.z * 1.5 + uTime * 7.0);
    float n = noise(q) * 0.55 + noise(q * 2.3 + vec3(3.1, 7.7, uTime * 9.0)) * 0.3 + noise(q * 4.9 + vec3(9.4, 1.3, uTime * 19.0)) * 0.15;
    float skirt = smoothstep(0.0, 0.42, along + 0.35 * (n - 0.5)); // (torn off into the air behind)
    float body = mix(0.3, 1.0, along) * (0.35 + 1.15 * n * n + 0.5 * rim);
    vec3 hot = vec3(1.0, 0.92, 0.7), yel = vec3(1.0, 0.62, 0.1), ora = vec3(1.0, 0.3, 0.02), red = vec3(0.7, 0.04, 0.0);
    float k = along * (0.55 + 0.65 * n);
    vec3 c = k > 0.75 ? mix(yel, hot, clamp((k - 0.75) / 0.25, 0.0, 1.0)) : k > 0.45 ? mix(ora, yel, (k - 0.45) / 0.3) : mix(red, ora, k / 0.45);
    float a = uHeat * body * soft * skirt * (uShimmer > 0.5 ? 0.1 * n : 0.95);
    if (uShimmer > 0.5) c = mix(vec3(1.0, 0.9, 0.8), c, 0.4);
    gl_FragColor = vec4(clamp(c * (0.85 + 0.45 * uHeat), 0.0, 1.6), clamp(a, 0.0, 1.0));
  }`;
const PTS_V = /* glsl */ `
  attribute float aLife; attribute float aSize;
  varying float vLife; varying float vNear;
  void main() {
    vLife = aLife;
    vec4 w = modelViewMatrix * vec4(position, 1.0);
    vNear = smoothstep(1.5, 6.0, -w.z); // (fading out right in front of the camera)
    gl_PointSize = clamp(aSize * (300.0 / max(1.0, -w.z)), 0.0, 256.0);
    gl_Position = projectionMatrix * w;
  }`;
const PTS_F = /* glsl */ `
  varying float vLife; varying float vNear;
  void main() {
    vec2 d = gl_PointCoord - 0.5; float r = length(d);
    if (r > 0.5 || vLife <= 0.0) discard;
    float soft = 1.0 - smoothstep(0.0, 0.5, r); // (smoothstep with edge0 > edge1 is undefined in GLSL)
    // hot when born, cooling to embers, then smoke
    vec3 hot = vec3(1.0, 0.7, 0.25), ember = vec3(0.95, 0.22, 0.02), smoke = vec3(0.16, 0.14, 0.14);
    vec3 c = vLife > 0.6 ? mix(ember, hot, (vLife - 0.6) / 0.4) : vLife > 0.3 ? mix(smoke, ember, (vLife - 0.3) / 0.3) : smoke;
    float a = clamp(soft * (vLife > 0.3 ? 0.9 : vLife / 0.3 * 0.45) * vNear, 0.0, 1.0);
    gl_FragColor = vec4(c * (vLife > 0.3 ? 1.15 : 0.9), a);
  }`;

let GLOW = null;
function glowTex() {
  if (GLOW) return GLOW;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,255,240,1)");
  gr.addColorStop(0.25, "rgba(255,220,140,0.9)");
  gr.addColorStop(0.6, "rgba(255,120,30,0.35)");
  gr.addColorStop(1, "rgba(255,60,0,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  GLOW = new THREE.CanvasTexture(cv);
  return GLOW;
}

const NP = 160; // trail particles per body
function makeFire(scene) {
  const sheathMat = new THREE.ShaderMaterial({ vertexShader: SHEATH_V, fragmentShader: SHEATH_F, uniforms: { uHeat: { value: 0 }, uTime: { value: 0 }, uShimmer: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const shimmerMat = sheathMat.clone();
  shimmerMat.uniforms = { uHeat: { value: 0 }, uTime: { value: 0 }, uShimmer: { value: 1 } };
  shimmerMat.blending = THREE.NormalBlending;
  const sphere = new THREE.SphereGeometry(1, 48, 32);
  const sheath = new THREE.Mesh(sphere, sheathMat), shimmer = new THREE.Mesh(sphere, shimmerMat);
  sheath.renderOrder = 6;
  shimmer.renderOrder = 5;
  const bow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  bow.renderOrder = 7;
  const pos = new Float32Array(NP * 3), life = new Float32Array(NP), size = new Float32Array(NP), vel = new Float32Array(NP * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aLife", new THREE.BufferAttribute(life, 1));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  const trail = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: PTS_V, fragmentShader: PTS_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  trail.frustumCulled = false;
  trail.renderOrder = 4;
  const group = new THREE.Group();
  group.add(sheath, shimmer, bow);
  scene.add(group, trail);
  return { group, sheath, shimmer, bow, trail, pos, life, size, vel, next: 0, heat: 0, id: null, used: false, carry: 0, p: new THREE.Vector3(), v: new THREE.Vector3() };
}

/**
 * A looping rush of air (sfx.js's mixer: its sliders, the sound switch and the limiter apply): rumbly noise through a
 * low-pass. set(gain, cutoff Hz) eases to them; silent in hidden tabs and with the sound off. The re-entry's roar,
 * freefall's wind, a canopy's flutter.
 */
export function createNoiseLoop() {
  let snd = null;
  return {
    set(g, f = 600) {
      if (!SFX.on || document.hidden) g = 0;
      if (!snd && g > 0.005) {
        const core = audioCore();
        if (!core) return;
        const c = core.ctx, buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < d.length; i++) (last = last * 0.96 + (Math.random() * 2 - 1) * 0.04), (d[i] = last * 6 + (Math.random() * 2 - 1) * 0.25);
        const src = c.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const lp = c.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 300;
        const gain = c.createGain();
        gain.gain.value = 0;
        src.connect(lp).connect(gain).connect(core.sfx);
        src.start();
        snd = { c, src, lp, gain };
      }
      if (!snd) return;
      const now = snd.c.currentTime;
      snd.gain.gain.setTargetAtTime(g, now, 0.12);
      snd.lp.frequency.setTargetAtTime(f, now, 0.15);
    },
    stop() {
      if (!snd) return;
      try {
        snd.src.stop();
      } catch {}
      snd = null;
    },
  };
}

const fin = (x) => Number.isFinite(x);
const vfin = (v) => Boolean(v) && fin(v.x) && fin(v.y) && fin(v.z);

export const createFireLight = () => Object.assign(new THREE.PointLight(0xff7a2a, 0, 60, 1.6), { name: "reentryLight" });
export function createReentry({ scene }) {
  const pool = [];
  const Z = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3(), q = new THREE.Quaternion();
  // your fire's light: one, made now and always in the scene (dark when you're not burning). Adding a light, or hiding
  // one, changes how many the scene has, and every lit material then recompiles: a stall, frames dropped, mid-fall
  const light = scene.getObjectByName("reentryLight") ?? scene.add(createFireLight()).children.at(-1); // (world.js puts it there first)
  let mine = null;
  // the roar (yours): noise through a band that opens with the heat
  const roar = createNoiseLoop();
  const sound = (k) => (k > 0.02 && SEE.hum?.("fire", k), roar.set(0.32 * k, 220 + 1800 * k));

  return {
    /** bodies: [{ id, p, v, heat, mine }] (heat 0..1): each gets a fire, which fades out once it's gone. */
    update(dt, t, bodies, reduced) {
      for (const f of pool) f.used = false;
      let mineHeat = 0;
      for (const b of bodies) {
        // (nothing that isn't a number gets near a shader: a NaN position or heat would be a NaN fire)
        if (!(b.heat > 0.01) || !vfin(b.p) || !vfin(b.v)) continue;
        let f = pool.find((x) => x.id === b.id) ?? pool.find((x) => !x.used && x.heat <= 0.01);
        // yours always burns: the pool full of others' (Send Royale's sky of falling players), the coolest gives way
        if (!f && b.mine && pool.length >= 4) f = pool.filter((x) => !x.used).reduce((lo, x) => (!lo || x.heat < lo.heat ? x : lo), null);
        if (!f) {
          if (pool.length >= 4) continue;
          f = makeFire(scene);
          pool.push(f);
        }
        f.id = b.id;
        f.used = true;
        f.target = clamp(b.heat, 0, 1);
        f.p.copy(b.p);
        f.v.copy(b.v);
        if (b.mine) (mineHeat = f.target), (mine = f);
      }
      for (const f of pool) {
        const want = f.used ? f.target : 0;
        f.heat = clamp(f.heat + (want - f.heat) * Math.min(1, Math.max(0, dt) * (want > f.heat ? 4 : 1.6)), 0, 1);
        if (!fin(f.heat)) f.heat = 0;
        const on = f.heat > 0.01;
        f.group.visible = on;
        if (on) {
          const k = f.heat;
          // its way: along the fall (straight down when it's barely moving)
          if (f.v.lengthSq() > 1e-4) dir.copy(f.v).normalize();
          else dir.set(0, -1, 0);
          q.setFromUnitVectors(Z, dir);
          f.group.position.copy(f.p).addScaledVector(dir, 0.6).y += 0.9;
          f.group.quaternion.copy(q);
          // (slim enough that the camera, following just behind you, looks past it rather than from inside it)
          const r = 0.95 + 0.45 * k, len = r * (1.3 + 1.5 * k);
          f.sheath.scale.set(r, r, len);
          f.sheath.position.set(0, 0, -len * 0.4);
          f.shimmer.scale.set(r * 1.35, r * 1.35, len * 1.15);
          f.shimmer.position.set(0, 0, -len * 0.45);
          f.bow.scale.setScalar(1.8 + 2.4 * k);
          f.bow.position.set(0, 0, 0.9);
          f.bow.material.opacity = Math.min(1, 0.3 + k);
          // (time wrapped: hours in, a big uTime loses the noise's precision)
          for (const m of [f.sheath.material, f.shimmer.material]) (m.uniforms.uHeat.value = k), (m.uniforms.uTime.value = reduced || !fin(t) ? 0 : t % 600);
          // the trail: new embers at the sheath's skirt, left where they are (you fall on away from them)
          if (!reduced) {
            f.carry += dt * (90 + 200 * k);
            while (f.carry >= 1) {
              f.carry -= 1;
              const i = f.next;
              f.next = (f.next + 1) % NP;
              const jx = (Math.random() - 0.5) * r, jy = (Math.random() - 0.5) * r, jz = (Math.random() - 0.5) * r;
              f.pos[i * 3] = f.p.x + jx;
              f.pos[i * 3 + 1] = f.p.y + 0.9 + jy;
              f.pos[i * 3 + 2] = f.p.z + jz;
              f.life[i] = 1;
              f.size[i] = 0.35 + 0.6 * k + 0.4 * Math.random();
              // most of the fall's own speed (the air drags them back, so they stream out behind), and a lazy spread
              f.vel[i * 3] = f.v.x * 0.8 + jx * 3;
              f.vel[i * 3 + 1] = f.v.y * 0.8 + jy * 3;
              f.vel[i * 3 + 2] = f.v.z * 0.8 + jz * 3;
            }
          }
        }
        // the embers age (even once the fire's out, they finish)
        let any = false;
        for (let i = 0; i < NP; i++) {
          if (f.life[i] <= 0) continue;
          any = true;
          f.life[i] -= dt / 0.9;
          f.pos[i * 3] += f.vel[i * 3] * dt;
          f.pos[i * 3 + 1] += f.vel[i * 3 + 1] * dt + (f.life[i] < 0.3 ? 1.5 * dt : 0); // (smoke rises)
          f.pos[i * 3 + 2] += f.vel[i * 3 + 2] * dt;
          if (f.life[i] < 0.3) f.size[i] += dt * 2.5;
        }
        f.trail.visible = any;
        if (any) for (const a of ["position", "aLife", "aSize"]) f.trail.geometry.attributes[a].needsUpdate = true;
      }
      // your light, on your fire
      const lk = mine && mine.heat > 0.01 ? mine.heat : 0;
      light.intensity = 40 * lk;
      if (lk > 0) light.position.copy(mine.group.position);
      if (!lk && mine && mine.heat <= 0.01) mine = null;
      sound(mineHeat);
    },
    /** For tests: every number the fire hands the GPU is finite (and its light's), and how hot each is. */
    stats() {
      let ok = fin(light.intensity) && vfin(light.position);
      for (const f of pool) {
        ok &&= fin(f.heat) && vfin(f.group.position) && fin(f.group.quaternion.x) && vfin(f.sheath.scale) && fin(f.sheath.material.uniforms.uHeat.value) && fin(f.sheath.material.uniforms.uTime.value);
        for (let i = 0; i < NP * 3 && ok; i++) ok = fin(f.pos[i]);
        for (let i = 0; i < NP && ok; i++) ok = fin(f.size[i]) && fin(f.life[i]);
      }
      return { finite: ok, fires: pool.length, light: Math.round(light.intensity), heats: pool.map((f) => Math.round(f.heat * 100) / 100) };
    },
    /** How hot your own fire is now (0..1). */
    heatOf(id) {
      return pool.find((f) => f.id === id)?.heat ?? 0;
    },
    dispose() {
      for (const f of pool) {
        f.group.removeFromParent();
        f.trail.removeFromParent();
        f.trail.geometry.dispose();
        f.sheath.material.dispose();
        f.shimmer.material.dispose();
      }
      pool.length = 0;
      light.removeFromParent();
      roar.stop();
    },
  };
}
