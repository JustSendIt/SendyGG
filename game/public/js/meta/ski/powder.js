// Powder on the ski mountains (UNIVERSE.md §4 "The mountains and the ski resort"): loose snow off the groomed trails
// that slows you and takes your skis a little way down (ride.js powderAt), the tracks every skier leaves behind (two
// grooves laid on the snow, packed snow you ski faster in, filling back in over ten minutes), the spray off your edges,
// and the snowfall. A fall comes at random-looking times, the same on every screen (resort.js snowfallAt on the server's
// clock); while it falls the tracks fill in and the powder lies deep again. Reduced motion: no flakes or spray (the snow
// still comes, the tracks still fill).
//
//   const P = createPowder({ meta, M, groundAt, now }); P.depthAt(x, z); P.stamp(id, x, z, heading, onSnow); P.update(...)
import * as THREE from "three";
import { SNOWFALL, snowfallAt } from "./resort.js";

const N = 720; // points per track: one each STEP m, so about 575 m of it
const STEP = 0.8;
const HALF = 0.26; // the two grooves' half-spread (ski to ski)
const CELL = 2; // the packed-snow map's cells (m)
const FLAKES = { 3: 1800, 2: 1100, 1: 600 };

const trackVert = /* glsl */ `
  attribute float aT;
  attribute float aOn;
  attribute float aV;
  varying float vT;
  varying float vOn;
  varying float vV;
  void main() {
    vT = aT;
    vOn = aOn;
    vV = aV;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }`;
const trackFrag = /* glsl */ `
  uniform float uNow, uFill, uFallA, uFallB;
  uniform vec3 uKey;
  varying float vT;
  varying float vOn;
  varying float vV;
  void main() {
    if (vOn < 0.99) discard;
    // it fills back in on its own, and faster under a fall that began after it was made
    float k = 1.0 - smoothstep(0.0, uFill, uNow - vT);
    if (vT < uFallA) k *= 1.0 - smoothstep(uFallA, uFallB, uNow);
    // two grooves across the ribbon, one per ski, soft at their edges
    float g = 1.0 - smoothstep(0.05, 0.15, abs(abs(vV - 0.5) - 0.26));
    float a = k * g * 0.45;
    if (a < 0.01) discard;
    float lit = clamp(max(max(uKey.r, uKey.g), uKey.b), 0.18, 1.0);
    gl_FragColor = vec4(vec3(0.4, 0.46, 0.66) * lit, a);
  }`;
const flakeVert = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uT;
  uniform vec3 uCam;
  uniform float uSize;
  varying float vA;
  void main() {
    // a box of flakes round the camera, each falling and drifting, wrapped so the box follows you
    vec3 p = aSeed.xyz;
    p.y = mod(p.y - uT * (1.1 + aSeed.w * 0.7), 36.0);
    p.x += sin(uT * (0.6 + aSeed.w) + aSeed.w * 30.0) * 0.8;
    p.z += cos(uT * (0.5 + aSeed.w) + aSeed.w * 17.0) * 0.8;
    vec3 w = vec3(uCam.x + mod(p.x - uCam.x + 32.0, 64.0) - 32.0, uCam.y - 14.0 + p.y, uCam.z + mod(p.z - uCam.z + 32.0, 64.0) - 32.0);
    vec4 mv = viewMatrix * vec4(w, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.6 + aSeed.w * 0.8) / max(1.0, -mv.z);
    vA = smoothstep(36.0, 4.0, -mv.z);
  }`;
const flakeFrag = /* glsl */ `
  uniform float uK;
  uniform vec3 uKey;
  varying float vA;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a = smoothstep(0.5, 0.15, length(c)) * vA * uK;
    if (a < 0.01) discard;
    float lit = clamp(max(max(uKey.r, uKey.g), uKey.b), 0.35, 1.0);
    gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * lit, a * 0.85);
  }`;

/**
 * @param o.meta      the world's API (its scene, fx, engine)
 * @param o.M         resort.js mountainsOf(sky) (which snow is groomed)
 * @param o.groundAt  the ground as drawn (scene.js): where the tracks lie
 * @param o.now       the server's clock (ms)
 * @param o.light     the ranges' light uniforms (uKey: the tracks and flakes dim at night)
 */
export function createPowder({ meta, M, groundAt, now = () => Date.now(), light = null }) {
  const group = new THREE.Group();
  group.name = "ski-powder";
  meta.scene.add(group);
  const t0 = now();
  const secs = (ms) => (ms - t0) / 1000; // the shaders' time: seconds since we began (floats keep their precision)
  const uKey = light?.uKey ?? { value: new THREE.Color(1, 1, 1) };
  const trackU = { uNow: { value: 0 }, uFill: { value: SNOWFALL.fillMs / 1000 }, uFallA: { value: -1e9 }, uFallB: { value: -1e9 }, uKey };
  const trackMat = new THREE.ShaderMaterial({ uniforms: trackU, vertexShader: trackVert, fragmentShader: trackFrag, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const index = [];
  for (let k = 0; k < N - 1; k++) index.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);

  // --- tracks: one ribbon per skier, a ring of points --------------------------------------------------------------------
  const tracks = new Map(); // id → { mesh, w, last, pos, aT, aOn }
  function track(id) {
    let tr = tracks.get(id);
    if (tr) return tr;
    if (tracks.size >= 10) {
      // the oldest someone else's goes (yours is "me")
      let old = null;
      for (const [k, v] of tracks) if (k !== "me" && (!old || v.at < old[1].at)) old = [k, v];
      if (old) (old[1].mesh.geometry.dispose(), group.remove(old[1].mesh), tracks.delete(old[0]));
    }
    const g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage);
    const aT = new THREE.BufferAttribute(new Float32Array(N * 2), 1).setUsage(THREE.DynamicDrawUsage);
    const aOn = new THREE.BufferAttribute(new Float32Array(N * 2), 1).setUsage(THREE.DynamicDrawUsage);
    const aV = new THREE.BufferAttribute(new Float32Array(N * 2).map((_, i) => i % 2), 1);
    g.setAttribute("position", pos);
    g.setAttribute("aT", aT);
    g.setAttribute("aOn", aOn);
    g.setAttribute("aV", aV);
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, trackMat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    tr = { mesh, pos, aT, aOn, w: 0, last: null, at: 0 };
    tracks.set(id, tr);
    return tr;
  }
  const packed = new Map(); // cell → when it was last skied (s)
  const key = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  function put(tr, i, x, z, hx, hz, t, on) {
    const ax = -hz, az = hx, g = groundAt(x, z) + 0.035;
    const p = tr.pos.array;
    p.set([x + ax * HALF, g, z + az * HALF, x - ax * HALF, g, z - az * HALF], i * 6);
    tr.aT.array[i * 2] = tr.aT.array[i * 2 + 1] = t;
    tr.aOn.array[i * 2] = tr.aOn.array[i * 2 + 1] = on;
  }
  function touched(tr, i) {
    tr.pos.addUpdateRange(i * 6, 6);
    tr.aT.addUpdateRange(i * 2, 2);
    tr.aOn.addUpdateRange(i * 2, 2);
  }
  /** A skier at (x, z) heading `heading` (yaw), on the snow or not: their track grows every STEP m (none in the air). */
  function stamp(id, x, z, heading, onSnow) {
    const tr = track(id);
    tr.at = performance.now();
    if (!onSnow) return void (tr.last = null);
    if (tr.last && Math.hypot(x - tr.last.x, z - tr.last.z) < STEP) return;
    const t = secs(now()), hx = Math.sin(heading), hz = Math.cos(heading);
    if (!tr.last) {
      // a fresh start (or a landing): a point that joins nothing, so no groove runs back to where you took off
      put(tr, tr.w, x, z, hx, hz, t, 0);
      touched(tr, tr.w);
      tr.w = (tr.w + 1) % N;
    }
    put(tr, tr.w, x, z, hx, hz, t, 1);
    touched(tr, tr.w);
    // the oldest point left joins nothing either (the ring has come round to it)
    const nx = (tr.w + 1) % N;
    tr.aOn.array[nx * 2] = tr.aOn.array[nx * 2 + 1] = 0;
    tr.aOn.addUpdateRange(nx * 2, 2);
    tr.w = nx;
    tr.last = { x, z };
    for (const a of [tr.pos, tr.aT, tr.aOn]) a.needsUpdate = true;
    packed.set(key(x, z), t);
  }

  // --- how deep it is -------------------------------------------------------------------------------------------------
  let fall = snowfallAt(now());
  /** The loose snow at (x, z), 0..1: none on a groomed trail; deep off them (deepest just after a fall); packed where
   *  someone skied since the last fall, filling back in over SNOWFALL.fillMs. */
  function depthAt(x, z) {
    if (M.summerAt?.(x, z) || M.sandAt?.(x, z) > 0.5) return 0; // (no snow on a summer mountain, nor on Sendy Beach's sand)
    const groomed = M.trailAt(x, z).groomed;
    if (groomed >= 0.98) return 0;
    const t = secs(now()), since = fall.last ? (now() - fall.last.start) / 3_600_000 : 9;
    let d = 0.6 + 0.4 * Math.max(0, 1 - since / 3); // fresh for three hours after a fall, then settled
    const p = packed.get(key(x, z));
    if (p != null && (!fall.last || p > secs(fall.last.start))) d *= 0.3 + 0.7 * Math.min(1, (t - p) / (SNOWFALL.fillMs / 1000));
    return d * (1 - groomed);
  }

  // --- the snowfall ---------------------------------------------------------------------------------------------------
  const tier0 = [1, 2, 3].includes(meta.engine.tier) ? meta.engine.tier : 3;
  const nF = FLAKES[tier0];
  const fg = new THREE.BufferGeometry();
  const seeds = new Float32Array(nF * 4);
  for (let i = 0; i < nF; i++) seeds.set([Math.random() * 64, Math.random() * 36, Math.random() * 64, Math.random()], i * 4);
  fg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nF * 3), 3));
  fg.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const flakeU = { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uSize: { value: 70 }, uK: { value: 0 }, uKey };
  const flakes = new THREE.Points(fg, new THREE.ShaderMaterial({ uniforms: flakeU, vertexShader: flakeVert, fragmentShader: flakeFrag, transparent: true, depthWrite: false }));
  flakes.frustumCulled = false;
  flakes.visible = false;
  group.add(flakes);
  let told = null, fallAt = 0, sprayAt = 0, forced = null;

  return {
    depthAt,
    stamp,
    /** The snowfall now: { k, last, next } (resort.js snowfallAt). */
    fall: () => fall,
    /** Shows a snowfall of strength k (0..1) here and now, or null for the clock's own (photos, checks). */
    force(k) {
      forced = k == null ? null : Math.max(0, Math.min(1, k));
    },
    /**
     * Every frame: the clock in the shaders, the snowfall (its flakes round the camera while you're on the mountains; a
     * word when one begins), spray off your skis while you carve, brake or plough through powder.
     */
    update(dt, t, { reduced, onMtn, camera, inside = false, ride = null, flash = null }) {
      const ms = now();
      if (t - fallAt > 1) (fallAt = t), (fall = snowfallAt(ms));
      trackU.uNow.value = secs(ms);
      if (fall.last) (trackU.uFallA.value = secs(fall.last.start)), (trackU.uFallB.value = secs(fall.last.end));
      const k = forced ?? fall.k;
      flakes.visible = onMtn && k > 0 && !reduced && !inside; // (none in a lodge: under its roof)
      if (flakes.visible) {
        flakeU.uT.value = t;
        flakeU.uK.value = k;
        flakeU.uCam.value.copy(camera.position);
        flakeU.uSize.value = 70 * (window.devicePixelRatio || 1);
      }
      if (onMtn && k > 0 && fall.last && told !== fall.last.start) {
        told = fall.last.start;
        flash?.("❄️ Fresh snow is falling: the tracks fill in, the powder's deep again");
      }
      // spray: carving hard, braking, or ploughing through deep powder at speed
      const s = ride?.s;
      if (!reduced && s && s.onSnow && !s.rail && t - sprayAt > 0.07) {
        const sp = Math.hypot(s.vx, s.vz);
        const carve = Math.abs(s.edge) > 0.45 && sp > 8, brake = s.brake > 0.3 && sp > 4, plough = s.powder > 0.35 && sp > 6;
        if (carve || brake || plough) {
          sprayAt = t;
          // out to the side the edges push the snow (the outside of the turn), or ahead of a braking plough
          const fx = Math.sin(s.heading), fz = Math.cos(s.heading), side = Math.sign(s.edge || 1);
          const dx = brake ? fx : -fz * side, dz = brake ? fz : fx * side;
          meta.fx.spray?.(s.x, s.y - s.sink, s.z, dx, dz, plough ? 6 : carve ? 4 : 3);
        }
      }
    },
    dispose() {
      for (const tr of tracks.values()) tr.mesh.geometry.dispose();
      fg.dispose();
      trackMat.dispose();
      group.removeFromParent();
    },
  };
}
