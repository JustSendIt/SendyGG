// The wind over the islands (UNIVERSE.md §4 "Plants and the wind"): a calm breeze that never quite
// stops, and gusts that start at random times (every 8–40 s), sweep across the whole world as a
// travelling front with a direction, push the grass and the flowers over in rolling bands, and fade.
// The gusts are drawn from the UTC clock (slot k = the k-th 24 s of UTC time), so every player sees
// roughly the same gust at the same moment without a word over the network (as close as their clocks).
//
// Pure maths (no three.js): node tests import it. grass.js and flora.js put WIND_GLSL in their vertex
// shaders and fill its uniforms from wind.update() every frame; wind.at() is the same sum on the CPU.
//
//   const w = createWind(bounds);       // bounds: { x0, z0, x1, z1 } of the islands (metres)
//   w.update(Date.now(), t, calm = 1);  // every frame: t is the world's own clock (seconds), for the sway
//   w.uniforms                          // { uWT, uBreeze, uGustA, uGustB } for the shaders
//   w.at(x, z)                          // { x, z, gust }: the bend there now (calm + gusts), CPU side
import { smooth, lerp } from "../helpers.js";

export const WIND = {
  slot: 24, // s: one gust per slot of UTC time
  jitter: 16, // s: where in its slot it starts (gaps between gusts: 8–40 s)
  speed: [10, 15], // m/s: how fast the front sweeps across
  tail: [18, 34], // m: how far behind the front the push lasts (it dies away exponentially)
  rise: 7, // m: the front's ramp (the grass ahead of it stirs first)
  strength: [0.75, 1.25], // the gust's bend (1 ≈ a 0.5 m blade bent over to 80°)
  spread: 0.55, // rad: a gust's heading round the prevailing wind
  calm: 0.11, // the calm breeze's bend
  fade: 0.35, // how much a gust weakens on its way across (it's this much weaker leaving than arriving)
  margin: 30, // m: the front starts this far upwind of the islands and ends as far downwind
  live: 4, // gusts in flight at once at most (a gust lives under 80 s: 4 slots less the jitter)
};

const TAU = Math.PI * 2;
/** A hash of an integer and a salt to [0, 1) (the same in every browser). */
export function hashK(k, salt = 0) {
  let h = (Math.imul(k | 0, 0x9e3779b1) ^ Math.imul(salt + 0x632be5ab, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The prevailing wind's heading (radians, 0 = toward +x) at UTC second `s`: from the west, wandering ±60° hour to hour. */
export function prevailing(s) {
  const hr = s / 3600, i = Math.floor(hr), f = smooth(0, 1, hr - i);
  const a = (hashK(i, 11) - 0.5) * 2.1, b = (hashK(i + 1, 11) - 0.5) * 2.1;
  return lerp(a, b, f) + 0.25;
}

/**
 * The gust of slot k: { k, start (UTC s), heading, dx, dz, speed, tail, strength, seed, life, s0 }
 * for the islands inside bounds { x0, z0, x1, z1 }.
 */
export function gustOf(k, bounds, out = {}) {
  const start = k * WIND.slot + hashK(k, 1) * WIND.jitter;
  const heading = prevailing(start) + (hashK(k, 2) - 0.5) * 2 * WIND.spread;
  const dx = Math.cos(heading), dz = Math.sin(heading);
  const speed = lerp(WIND.speed[0], WIND.speed[1], hashK(k, 3));
  const tail = lerp(WIND.tail[0], WIND.tail[1], hashK(k, 4));
  const strength = lerp(WIND.strength[0], WIND.strength[1], hashK(k, 5));
  // the islands' extent along its heading: the front starts upwind of them all and leaves when its tail is past
  const ax = bounds.x0 * dx, bx = bounds.x1 * dx, az = bounds.z0 * dz, bz = bounds.z1 * dz;
  const lo = Math.min(ax, bx) + Math.min(az, bz), hi = Math.max(ax, bx) + Math.max(az, bz);
  const s0 = lo - WIND.margin, span = hi - lo + 2 * WIND.margin;
  const life = (span + 2 * tail) / speed;
  out.k = k;
  out.start = start;
  out.heading = heading;
  out.dx = dx;
  out.dz = dz;
  out.speed = speed;
  out.tail = tail;
  out.strength = strength;
  out.seed = hashK(k, 6) * TAU;
  out.life = life;
  out.s0 = s0;
  out.span = span;
  return out;
}

/**
 * The gusts in flight at UTC second s (newest first, up to WIND.live), each with its front (m along its heading) and
 * envelope now. pool: objects to reuse (the frame allocates nothing).
 */
export function gustsAt(s, bounds, out = [], pool = null) {
  out.length = 0;
  const k0 = Math.floor(s / WIND.slot);
  for (let k = k0; k > k0 - WIND.live - 1 && out.length < WIND.live; k--) {
    const g = gustOf(k, bounds, pool ? pool[out.length] : {});
    const age = s - g.start;
    if (age < 0 || age > g.life) continue;
    g.age = age;
    g.front = g.s0 + g.speed * age;
    // it builds over 3 s, weakens a little on its way across and dies away over its last 6
    const across = Math.min(1, Math.max(0, (g.front - g.s0) / g.span));
    g.amp = g.strength * smooth(0, 3, age) * (1 - smooth(g.life - 6, g.life, age)) * (1 - WIND.fade * across);
    out.push(g);
  }
  return out;
}

/** How strongly gust g pushes at (x, z) (0..~1.1): the front's ramp, the tail behind it, a ragged edge, the rolling bands. */
export function gustPush(g, x, z, t = 0) {
  const s = x * g.dx + z * g.dz;
  const behind = g.front - s;
  const env = smooth(-WIND.rise, 0, behind) * Math.exp(-Math.max(behind, 0) / g.tail);
  const lat = -x * g.dz + z * g.dx;
  const rag = 0.8 + 0.2 * Math.sin(lat * 0.045 + g.seed) * Math.sin(lat * 0.017 + g.seed * 1.7);
  const roll = 0.78 + 0.22 * Math.sin(behind * 0.55 - t * 2.0 + g.seed);
  return g.amp * env * rag * roll;
}

// The same sums in the vertex shader. windAt(p) is the bend (world xz, ~0..1.2) at p from the calm breeze and the gusts.
export const WIND_GLSL = /* glsl */ `
uniform float uWT;
uniform vec4 uBreeze;   // the prevailing wind's direction (xy), the calm bend, the gusts' total for the flutter
uniform vec4 uGustA[${WIND.live}]; // a gust's direction (xy), its front (m along it), its amplitude now (0: none)
uniform vec4 uGustB[${WIND.live}]; // its tail (m), its rise (m), its seed, 0
vec2 windAt(vec2 p) {
  vec2 d = uBreeze.xy;
  float ph = dot(p, d) * 0.21 - uWT * 1.35;
  vec2 b = d * uBreeze.z * (0.85 + 0.45 * sin(ph) + 0.22 * sin(ph * 2.3 + p.y * 0.37));
  b += vec2(-d.y, d.x) * uBreeze.z * 0.32 * sin(uWT * 1.9 + p.x * 0.31 + p.y * 0.17);
  for (int i = 0; i < ${WIND.live}; i++) {
    vec4 A = uGustA[i];
    if (A.w <= 0.0) continue;
    vec4 B = uGustB[i];
    float behind = A.z - dot(p, A.xy);
    float env = smoothstep(-B.y, 0.0, behind) * exp(-max(behind, 0.0) / B.x);
    float lat = dot(p, vec2(-A.y, A.x));
    float rag = 0.8 + 0.2 * sin(lat * 0.045 + B.z) * sin(lat * 0.017 + B.z * 1.7);
    float roll = 0.78 + 0.22 * sin(behind * 0.55 - uWT * 2.0 + B.z);
    b += A.xy * (A.w * env * rag * roll);
  }
  return b;
}
`;

/**
 * The wind for a world inside bounds { x0, z0, x1, z1 }: its shader uniforms and their update.
 * Uniform values are typed arrays (three.js takes them as they are), so this module needs no three.js.
 */
export function createWind(bounds) {
  const uniforms = {
    uWT: { value: 0 },
    uBreeze: { value: new Float32Array([1, 0, WIND.calm, 0]) },
    uGustA: { value: new Float32Array(4 * WIND.live) },
    uGustB: { value: new Float32Array(4 * WIND.live) },
  };
  const live = [];
  const pool = Array.from({ length: WIND.live }, () => ({}));
  let wt = 0, calmK = 1;
  return {
    uniforms,
    bounds,
    /** Gust k of the schedule (tests, and anything that wants to know what's coming). */
    gustOf: (k) => gustOf(k, bounds),
    /** The gusts in flight (for tests and the debug line). */
    gusts: live,
    /**
     * ms: the UTC clock (Date.now()); t: the world's clock in seconds (the sway's phase);
     * calm: 1, or 0 under reduced motion (no breeze, no gusts: the plants stand still).
     */
    update(ms, t, calm = 1) {
      const s = ms / 1000;
      wt = t;
      calmK = calm;
      uniforms.uWT.value = t;
      const h = prevailing(s);
      const B = uniforms.uBreeze.value;
      B[0] = Math.cos(h);
      B[1] = Math.sin(h);
      B[2] = WIND.calm * calm;
      gustsAt(s, bounds, live, pool);
      const A = uniforms.uGustA.value, G = uniforms.uGustB.value;
      A.fill(0);
      G.fill(0);
      let total = 0;
      for (let i = 0; i < live.length; i++) {
        const g = live[i];
        A[i * 4] = g.dx;
        A[i * 4 + 1] = g.dz;
        A[i * 4 + 2] = g.front;
        A[i * 4 + 3] = g.amp * calm;
        G[i * 4] = g.tail;
        G[i * 4 + 1] = WIND.rise;
        G[i * 4 + 2] = g.seed;
        total += g.amp * calm;
      }
      B[3] = total;
    },
    /** The bend at (x, z) now, as the shader has it: { x, z } plus `gust`, the gusts' share of its length. */
    at(x, z, out = { x: 0, z: 0, gust: 0 }) {
      const B = uniforms.uBreeze.value, d0 = B[0], d1 = B[1], c = B[2];
      const ph = (x * d0 + z * d1) * 0.21 - wt * 1.35;
      const k = c * (0.85 + 0.45 * Math.sin(ph) + 0.22 * Math.sin(ph * 2.3 + z * 0.37));
      const side = c * 0.32 * Math.sin(wt * 1.9 + x * 0.31 + z * 0.17);
      const bx = d0 * k - d1 * side, bz = d1 * k + d0 * side;
      let gx = 0, gz = 0;
      for (const g of live) {
        const p = gustPush(g, x, z, wt) * calmK;
        gx += g.dx * p;
        gz += g.dz * p;
      }
      out.x = bx + gx;
      out.z = bz + gz;
      out.gust = Math.hypot(gx, gz);
      return out;
    },
  };
}
