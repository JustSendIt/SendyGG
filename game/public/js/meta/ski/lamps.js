// Night skiing (UNIVERSE.md §4 "The mountains and the ski resort"): floodlight poles down the edges of every trail,
// off by day. As night falls each trail's circuit trips on its own (some a little before others) and its lamps strike
// one after another from the top down, each warming up like a real metal-halide lamp: a flicker, then a climb to full.
// At dawn they go out again. What they throw: a warm pool on the snow under each one (the snow's shader in scene.js
// reads the nearest lit ones: `uLampP`/`uLampA`), a faint beam down from the head, and a glare seen from across the sea.
//
//   const spots = lampSpots(M, { treeAt }); const L = createLamps({ group, spots, groundAt, uniforms: LAMP_U });
//   L.update(dt, t, night, camera, tier, reduced)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { smooth } from "../../helpers.js";

export const LAMPS = {
  every: 46, // m between poles down a trail (they take turns, side to side)
  out: 3.6, // m past the trail's edge
  height: 9.5, // the pole's height (the heads at the top)
  reach: 19, // the pool's radius on the snow
  lit: 24, // the most pools the snow's shader draws (the nearest; fewer on lower quality)
  near: 280, // m: pools past this aren't drawn (the glare still is)
  on: [0.3, 0.55], // the night (daynight.js state.night, 0 by day, 1 at full night) a trail's circuit trips at
  off: 0.08, // how much lighter it must get again before it goes off
  step: 0.14, // s between lamps striking down a trail
  warm: 1.8, // s from the strike to full light
  liftGap: 7, // m from a chairlift's line (the chairs ride where a pole's head would be)
};
const WARM = new THREE.Color(1, 0.86, 0.64), OFF = new THREE.Color("#4a4560"), BLACK = new THREE.Color(0, 0, 0);

const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
};
function segDist(x, z, a, b) {
  const vx = b.x - a.x, vz = b.z - a.z, L = vx * vx + vz * vz || 1;
  const k = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / L));
  return Math.hypot(x - a.x - vx * k, z - a.z - vz * k);
}

/**
 * Where the poles stand: down each trail every `LAMPS.every` m, taking turns side to side, just past its edge; never on
 * another trail's snow, a plaza, under a chairlift, in a tree or off the mountain. Each one aims back across its trail
 * (its pool lies a sixth of the way in). Pure: the same every time.
 * @returns [{ trail, i (its place down the trail), x, z, ax, az (the aim), ry (facing the aim), th (its circuit's trip) }]
 */
export function lampSpots(M, { treeAt = () => false } = {}) {
  const segs = (M.lifts ?? []).flatMap((L) => L.path.slice(1).map((p, i) => [L.path[i], p]));
  const nearLift = (x, z) => segs.some(([a, b]) => segDist(x, z, a, b) < LAMPS.liftGap);
  const blocked = (x, z) => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dz]) => treeAt(x + dx, z + dz));
  const out = [];
  for (const T of M.trails) {
    const th = LAMPS.on[0] + (LAMPS.on[1] - LAMPS.on[0]) * hash(T.id);
    let side = hash(T.id + ":side") < 0.5 ? -1 : 1, i = 0;
    for (let s = 16; s < T.len - 8; s += LAMPS.every, side = -side) {
      const p = M.along(T.id, s, side * (T.w / 2 + LAMPS.out));
      const on = M.trailAt(p.x, p.z).trail;
      if (on && (on.id ?? on) !== T.id) continue;
      if (M.inPlaza(p.x, p.z) || !M.onMountains(p.x, p.z) || nearLift(p.x, p.z) || blocked(p.x, p.z)) continue;
      const aim = M.along(T.id, s, (side * T.w) / 6);
      out.push({ trail: T.id, i: i++, x: p.x, z: p.z, ax: aim.x, az: aim.z, ry: Math.atan2(aim.x - p.x, aim.z - p.z), th });
    }
  }
  return out;
}

/** A circuit's switch: on once the night passes its trip, off once it's lighter again by `LAMPS.off` (no flapping). */
export const circuitOn = (night, th, was) => (was ? night > th - LAMPS.off : night >= th);

/**
 * A lamp's light `age` s after it struck (negative: not yet): a few flickers in the first 0.45 s, then up to full by
 * `LAMPS.warm`. Reduced motion: a plain fade up.
 */
export function lampGlow(age, reduced = false) {
  if (age <= 0) return 0;
  if (age >= LAMPS.warm) return 1;
  if (reduced) return age / LAMPS.warm;
  if (age < 0.45) return [0.7, 0.05, 0.55, 0.1, 0.8, 0.2][Math.floor(age / 0.075)] ?? 0.25;
  return 0.25 + 0.75 * ((age - 0.45) / (LAMPS.warm - 0.45)) ** 1.5;
}

/**
 * The pools the snow draws: the `n` nearest lit lamps to (x, z) within `LAMPS.near`, each faded as it nears the cut (the
 * distance of the first one left out), so a pool never pops in or out as you ski.
 * @returns [{ i, k }] (k: its pool's strength, its light times the fade)
 */
export function pickPools(spots, glow, x, z, n) {
  const c = [];
  for (let i = 0; i < spots.length; i++) {
    if (glow[i] <= 0) continue;
    const d = Math.hypot(spots[i].ax - x, spots[i].az - z);
    if (d < LAMPS.near) c.push({ i, d });
  }
  c.sort((a, b) => a.d - b.d);
  const cut = c.length > n ? c[n].d : LAMPS.near;
  return c.slice(0, n).map(({ i, d }) => ({ i, k: glow[i] * (1 - smooth(0.7 * cut, cut, d)) }));
}

/** The snow shader's share: the pools' heads (xyz, strength) and aims (x, z, reach), and how many there are. */
export function lampUniforms() {
  return {
    uLampN: { value: 0 },
    uLampP: { value: Array.from({ length: LAMPS.lit }, () => new THREE.Vector4()) },
    uLampA: { value: Array.from({ length: LAMPS.lit }, () => new THREE.Vector4()) },
  };
}
/** The snow fragment shader's part (it has vW, n, albedo and col): the pools, added before the haze. */
export const LAMP_GLSL = {
  head: /* glsl */ `
  uniform vec4 uLampP[${LAMPS.lit}];
  uniform vec4 uLampA[${LAMPS.lit}];
  uniform float uLampN;`,
  body: /* glsl */ `
    // night skiing: the floodlights' pools (ski/lamps.js picks the nearest lit ones)
    vec3 lampL = vec3(0.0);
    for (int i = 0; i < ${LAMPS.lit}; i++) {
      if (float(i) >= uLampN) break;
      vec4 P = uLampP[i], A = uLampA[i];
      vec3 L = P.xyz - vW;
      float pool = 1.0 - smoothstep(0.0, A.z, length(vW.xz - A.xy));
      lampL += vec3(1.0, 0.86, 0.64) * P.w * pool * pool * (0.4 + 0.6 * max(0.0, dot(n, normalize(L))));
    }
    col += albedo * lampL * 0.95;`,
};

/**
 * The poles, their lamps, beams and glare (instanced: a few draw calls for every lamp on the mountains), and the switch.
 * @param o.group     the resort's group
 * @param o.spots     lampSpots(M, …)
 * @param o.groundAt  the snow as drawn
 * @param o.uniforms  lampUniforms() (shared with every area's snow material)
 * @param o.renderer  the engine's (the glare's size in pixels)
 */
export function createLamps({ group, spots, groundAt, uniforms, renderer = null }) {
  const n = spots.length, H = LAMPS.height;
  const steel = new THREE.MeshStandardMaterial({ color: "#8b8f9c", metalness: 0.7, roughness: 0.35 });
  // the pole (local +z faces the trail): a tapered mast, a crossarm at the top and two floodlight housings under it,
  // tipped down toward the snow, a junction box low down
  const tilt = new THREE.Matrix4().makeRotationX(0.62);
  const housing = (x) => new THREE.BoxGeometry(0.62, 0.42, 0.26).applyMatrix4(tilt).translate(x, H - 0.25, 0.28);
  const lensOf = (x) => new THREE.PlaneGeometry(0.52, 0.32).translate(0, 0, 0.14).applyMatrix4(tilt).translate(x, H - 0.25, 0.28);
  const poleGeo = mergeGeometries(
    [
      new THREE.CylinderGeometry(0.11, 0.19, H, 8).translate(0, H / 2, 0),
      new THREE.BoxGeometry(1.9, 0.12, 0.12).translate(0, H + 0.05, 0.05),
      housing(-0.62),
      housing(0.62),
      new THREE.BoxGeometry(0.32, 0.42, 0.2).translate(0, 1.4, 0.2),
      new THREE.CylinderGeometry(0.34, 0.4, 0.5, 8).translate(0, 0.05, 0),
    ].map((g) => g.toNonIndexed()),
  );
  const poles = new THREE.InstancedMesh(poleGeo, steel, n);
  poles.name = "ski-lamp-poles";
  poles.castShadow = true;
  const lensGeo = mergeGeometries([lensOf(-0.62), lensOf(0.62)]);
  const lensMat = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
  const lenses = new THREE.InstancedMesh(lensGeo, lensMat, n);
  lenses.name = "ski-lamp-lenses";
  // the beams: a cone from the head to the pool, bright at the head and gone by the snow, its sides fading where you
  // look along them (additive: black is nothing)
  const beamGeo = new THREE.CylinderGeometry(0.05, 1, 1, 20, 6, true).translate(0, -0.5, 0);
  const bk = new Float32Array(beamGeo.attributes.position.count);
  for (let v = 0; v < bk.length; v++) bk[v] = (1 + beamGeo.attributes.position.getY(v)) ** 2; // 1 at the head, 0 at the snow
  beamGeo.setAttribute("aK", new THREE.BufferAttribute(bk, 1));
  const beamMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute float aK;
      varying vec3 vC;
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vec4 w = m * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(m) * normal);
        vC = instanceColor * aK;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        float f = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
        gl_FragColor = vec4(vC * f * f, 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beams = new THREE.InstancedMesh(beamGeo, beamMat, n);
  beams.name = "ski-lamp-beams";
  beams.renderOrder = 3;
  // the glare: one point at each head, seen from anywhere (a dot far off; near, the lamp itself shows, so it fades)
  const gp = new Float32Array(n * 3), gc = new Float32Array(n * 3);
  const glareGeo = new THREE.BufferGeometry();
  glareGeo.setAttribute("position", new THREE.BufferAttribute(gp, 3));
  glareGeo.setAttribute("aCol", new THREE.BufferAttribute(gc, 3));
  const glareU = { uScale: { value: 360 } };
  const glare = new THREE.Points(
    glareGeo,
    new THREE.ShaderMaterial({
      uniforms: glareU,
      vertexShader: /* glsl */ `
        attribute vec3 aCol;
        uniform float uScale;
        varying vec3 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float px = 4.5 * uScale / -mv.z;
          gl_PointSize = clamp(px, 2.0, 44.0);
          vC = aCol * smoothstep(10.0, 30.0, -mv.z) * min(1.0, px / 2.0 + 0.35);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vC * (exp(-d * d * 7.0) + 0.7 * exp(-d * d * 45.0)), 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  glare.name = "ski-lamp-glare";
  glare.frustumCulled = false;
  glare.renderOrder = 4;

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), v3 = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  const head = spots.map((p, i) => {
    const g = groundAt(p.x, p.z), ga = groundAt(p.ax, p.az);
    poles.setMatrixAt(i, m4.compose(v3.set(p.x, g - 0.15, p.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.ry), s3.set(1, 1, 1)));
    lenses.setMatrixAt(i, m4);
    const hy = g - 0.15 + H - 0.4;
    gp.set([p.x + Math.sin(p.ry) * 0.4, hy, p.z + Math.cos(p.ry) * 0.4], i * 3);
    // the beam: from the head down to the aim on the snow, as wide as the pool
    const to = new THREE.Vector3(p.ax - p.x, ga - hy, p.az - p.z), len = to.length();
    beams.setMatrixAt(i, m4.compose(v3.set(p.x, hy, p.z), q.setFromUnitVectors(down, to.normalize()), s3.set(LAMPS.reach * 0.55, len, LAMPS.reach * 0.55)));
    return { x: p.x, y: hy, z: p.z };
  });
  for (let i = 0; i < n; i++) lenses.setColorAt(i, OFF), beams.setColorAt(i, BLACK);
  for (const m of [poles, lenses, beams]) {
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }
  group.add(poles, lenses, beams, glare);

  // the switch: per trail, its circuit and when it tripped; per lamp, its light now
  const circuits = new Map();
  for (const p of spots) if (!circuits.has(p.trail)) circuits.set(p.trail, { th: p.th, on: false, at: -Infinity });
  const glow = new Float32Array(n), drawn = new Float32Array(n).fill(-1);
  const c = new THREE.Color(), px = new THREE.Vector2();
  let first = true, anyLit = false;

  function paint() {
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (glow[i] === drawn[i] || (Math.abs(glow[i] - drawn[i]) < 0.01 && glow[i] > 0 && glow[i] < 1)) continue; // (always the last step to off or full)
      drawn[i] = glow[i];
      changed = true;
      const b = glow[i];
      lenses.setColorAt(i, c.copy(OFF).lerp(WARM, Math.min(1, b * 2)).multiplyScalar(1 + 3 * b));
      beams.setColorAt(i, c.copy(WARM).multiplyScalar(0.06 * b));
      c.copy(WARM).multiplyScalar(b);
      gc.set([c.r, c.g, c.b], i * 3);
    }
    if (!changed) return;
    lenses.instanceColor.needsUpdate = true;
    beams.instanceColor.needsUpdate = true;
    glareGeo.attributes.aCol.needsUpdate = true;
  }

  return {
    spots,
    glow,
    /** Every frame: the circuits against the night, each lamp's light, and the nearest pools for the snow. */
    update(dt, t, night, camera, tier = 3, reduced = false) {
      anyLit = false;
      for (const C of circuits.values()) {
        const on = circuitOn(night, C.th, C.on);
        if (on !== C.on) (C.on = on), (C.at = first ? -Infinity : t);
      }
      for (let i = 0; i < n; i++) {
        const C = circuits.get(spots[i].trail);
        if (C.on) glow[i] = lampGlow(t - C.at - spots[i].i * LAMPS.step, reduced);
        else glow[i] = Math.max(0, glow[i] - dt / 0.35);
        if (glow[i] > 0) anyLit = true;
      }
      first = false;
      paint();
      if (renderer) glareU.uScale.value = renderer.getDrawingBufferSize(px).y / 2;
      beams.visible = glare.visible = anyLit;
      const want = !anyLit || !camera ? 0 : tier <= 1 ? 8 : tier === 2 ? 16 : LAMPS.lit;
      const picks = want ? pickPools(spots, glow, camera.position.x, camera.position.z, want) : [];
      uniforms.uLampN.value = picks.length;
      picks.forEach(({ i, k }, j) => {
        uniforms.uLampP.value[j].set(head[i].x, head[i].y, head[i].z, k);
        uniforms.uLampA.value[j].set(spots[i].ax, spots[i].az, LAMPS.reach, 0);
      });
    },
    stats: () => ({ lamps: n, lit: Array.from(glow).filter((g) => g > 0.99).length, pools: uniforms.uLampN.value }),
    dispose() {
      for (const m of [poles, lenses, beams, glare]) m.removeFromParent(), m.geometry.dispose(), m.material.dispose();
    },
  };
}
