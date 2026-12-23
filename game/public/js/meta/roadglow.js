// The roads as energy lanes, and the charge they give a Sendling (roadcharge.js has the rule: on a road nitro lasts).
// The owner, 2026-12-08: "make them look futuristics and holographics like etheric energy is boosting and powering up
// your sendling".
//
//   const glow = roadGlow(segs, shapes, w)    one mesh over the whole world's roads (islands.js): down the middle of
//                                             every road a lane of light whose pulses flow along it, two threads of
//                                             energy winding round it, a holographic sheen across it, and a neon kerb
//                                             glowing in from every edge of the traced surface (road-surface.js
//                                             shapes); ENERGY_Y up, a real height over the dashes
//   glow.update(t, look, dark)                every frame (look: roadcharge.js energyLook; dark 0..1: world.js
//                                             darkness(), brighter at night)
//   const charge = createCharge({ scene })    the etheric charge round each Sendling on a road
//   charge.begin(t, look, dark)               every frame, then for everyone in sight:
//   charge.add(id, pos, road, nitro, dt)      road: on one now; nitro: burning (null: from how fast it's going)
//   charge.end(dt)
//
// What it costs: one draw call for every road in the world, one for every charge in sight (an instanced column, no
// lights). Lime and white on the dark road (ETHER: light only adds, so on the districts' own pale roads it washed out by
// day), a cool tint through the sheen (mats.js PAL); additive, no depth written, so where two roads meet their light
// only adds. On at every quality (the owner, 2026-12-10: "Add back in the etheric road designs": at Low and at Auto's
// last step it used to go out); with reduced motion it glows steadily and nothing flows or rises. Nothing flashes: the
// pulses glide past at a walk's pace apart.
import * as THREE from "three";
import { PAL } from "./mats.js";

/** Sendy Universe's road itself: dark glass, day and night, whatever its district's ground (islands.js). */
export const ETHER = "#17132f";
export const ENERGY_Y = 0.11; // (road-surface.js: the road at 0.06, its dashes at 0.085; 2.5 cm clear of both)

const key = (x, z) => `${Math.round(x * 100)}:${Math.round(z * 100)}`;
const widthOf = (s, w) => (typeof s[6] === "number" ? s[6] : w);

/** The roads joined end to end where one simply runs on into the next (an arc's 2° runs, a straight's pieces): a
 *  polyline each, so the lane's light runs on without a seam. */
export function laneChains(segs, w = 4.6) {
  const starts = new Map(), ends = new Map();
  segs.forEach((s, i) => {
    const a = key(s[0], s[1]), b = key(s[2], s[3]);
    (starts.get(a) ?? starts.set(a, []).get(a)).push(i);
    (ends.get(b) ?? ends.set(b, []).get(b)).push(i);
  });
  const next = (i) => {
    const k = key(segs[i][2], segs[i][3]), on = starts.get(k), into = ends.get(k);
    return on?.length === 1 && into?.length === 1 && widthOf(segs[on[0]], w) === widthOf(segs[i], w) ? on[0] : -1;
  };
  const hasPrev = new Set();
  segs.forEach((_, i) => {
    const n = next(i);
    if (n >= 0) hasPrev.add(n);
  });
  const seen = new Set(), out = [];
  const walk = (i0) => {
    const pts = [[segs[i0][0], segs[i0][1]]];
    for (let i = i0; i >= 0 && !seen.has(i); i = next(i)) (seen.add(i), pts.push([segs[i][2], segs[i][3]]));
    out.push({ pts, w: widthOf(segs[i0], w) });
  };
  segs.forEach((_, i) => !hasPrev.has(i) && walk(i));
  segs.forEach((_, i) => !seen.has(i) && walk(i)); // (closed loops: a whole circle with nothing on it)
  return out;
}

/** A strip down a polyline: [x, y, z] pairs either side (half width `hw` each side, or 0 and `hw` to one side) and the
 *  lane coordinates (metres along, 0..1 across, kind). */
function strip(pts, hw, kind, side, pos, lane, idx, closed = false) {
  const n = pts.length, base = pos.length / 3;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[i > 0 ? i - 1 : closed ? n - 1 : i], b = pts[i < n - 1 ? i + 1 : closed ? 0 : i];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1;
    (tx /= tl), (tz /= tl);
    const nx = -tz * side, nz = tx * side; // (side 1: left of the way it runs)
    if (i > 0) u += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    if (kind === 0) pos.push(p[0] + nx * hw, ENERGY_Y, p[1] + nz * hw, p[0] - nx * hw, ENERGY_Y, p[1] - nz * hw);
    else pos.push(p[0], ENERGY_Y, p[1], p[0] + nx * hw, ENERGY_Y, p[1] + nz * hw);
    lane.push(u, 0, kind, u, 1, kind);
  }
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const a = base + i * 2, b = base + ((i + 1) % n) * 2;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
}

const area = (loop) => {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x0, z0] = loop[i], [x1, z1] = loop[(i + 1) % loop.length];
    s += x0 * z1 - x1 * z0;
  }
  return s / 2;
};

const laneVert = /* glsl */ `
  attribute vec3 lane;
  varying vec3 vL;
  varying float vFar;
  void main() {
    vL = lane;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFar = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const laneFrag = /* glsl */ `
  uniform float uT, uFlow, uK;
  uniform vec3 uLime, uWhite, uCool;
  varying vec3 vL;
  varying float vFar;
  void main() {
    float a;
    vec3 c;
    if (vL.z > 0.5) {
      // the edges: a neon kerb, and its soft glow in from it
      float e = 1.0 - vL.y;
      a = e * e * 0.5 + smoothstep(0.62, 0.9, e) * 0.6;
      c = mix(uLime, uWhite, 0.25);
    } else {
      float x = vL.y * 2.0 - 1.0; // -1..1 across
      // (the lane of light down the middle: ~0.8 m, wider far off, so from the Deck the whole Flower of Life is drawn in it)
      float core = exp(-x * x * mix(36.0, 8.0, smoothstep(50.0, 200.0, vFar)));
      float ph = fract((vL.x - uT * 10.0 * uFlow) / 9.0); // pulses 9 m apart, gliding along at 10 m/s
      float pulse = uFlow * smoothstep(0.0, 0.05, ph) * (1.0 - smoothstep(0.05, 0.6, ph));
      float sheen = 0.5 + 0.5 * sin(vL.x * 0.12 + x * 2.2 + uT * 0.4 * uFlow); // slow holographic bands
      // two threads of energy winding round the lane, one on either side, and fine bars of light across it (close to)
      float w = 0.5 * sin(vL.x * 0.35 - uT * 1.8 * uFlow), near = 1.0 - smoothstep(30.0, 110.0, vFar);
      float thread = (exp(-(x - w) * (x - w) * 110.0) + exp(-(x + w) * (x + w) * 110.0)) * (0.35 + 0.65 * near);
      float bar = smoothstep(0.42, 0.5, abs(fract(vL.x / 1.5) - 0.5)) * near * (1.0 - x * x);
      a = core * (0.42 + 0.64 * pulse + 0.18 * (1.0 - uFlow)) + (0.08 + 0.07 * sheen) * (1.0 - x * x) + 0.14 * pulse * (1.0 - abs(x)) + 0.4 * thread + 0.09 * bar;
      c = mix(mix(uLime, uCool, (0.35 * sheen + 0.5 * min(1.0, thread)) * (1.0 - core)), uWhite, 0.55 * pulse * core + 0.2 * core);
    }
    a = max(0.0, a * uK * (1.0 - smoothstep(170.0, 420.0, vFar) * 0.35)); // (never below 0: a negative would subtract light)
    gl_FragColor = vec4(c * a, 1.0);
  }`;

const lin = (hex) => new THREE.Color(hex);

export function roadGlow(segs, shapes = [], w = 4.6) {
  const pos = [], lane = [], idx = [];
  for (const { pts, w: cw } of laneChains(segs, w)) if (pts.length > 1) strip(pts, cw / 2 - 0.2, 0, 1, pos, lane, idx);
  for (const { outer, holes } of shapes)
    for (const [loop, hole] of [[outer, false], ...holes.map((h) => [h, true])]) {
      if (loop.length < 3) continue;
      // (the road's side of this edge: inside the outer loop, outside a hole)
      const side = (area(loop) > 0 ? 1 : -1) * (hole ? -1 : 1);
      strip(loop, 0.7, 1, side, pos, lane, idx, true);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("lane", new THREE.Float32BufferAttribute(lane, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({
    vertexShader: laneVert,
    fragmentShader: laneFrag,
    uniforms: { uT: { value: 0 }, uFlow: { value: 1 }, uK: { value: 1 }, uLime: { value: lin(PAL.acid) }, uWhite: { value: lin(PAL.white) }, uCool: { value: lin(PAL.diamond) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "roadEnergy";
  mesh.renderOrder = 2;
  mesh.update = (t, look = { on: true, flow: true }, dark = 0) => {
    mesh.visible = look.on;
    if (!look.on) return;
    const u = mat.uniforms;
    u.uT.value = look.flow ? t % 3600 : 0;
    u.uFlow.value = look.flow ? 1 : 0;
    u.uK.value = 0.95 + 0.45 * dark;
  };
  return mesh;
}

// --- the charge: energy rising round a Sendling on a road ---------------------------------------------------------
const chargeVert = /* glsl */ `
  attribute float aK;
  attribute float aSeed;
  varying vec2 vUv;
  varying float vK, vSeed;
  void main() {
    vUv = uv;
    vK = aK;
    vSeed = aSeed;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }`;
const chargeFrag = /* glsl */ `
  uniform float uT, uFlow, uDark;
  uniform vec3 uLime, uWhite;
  varying vec2 vUv;
  varying float vK, vSeed;
  void main() {
    float u = vUv.x, v = vUv.y;
    float rise = fract(v * 1.5 - (uT * 1.2 + vSeed) * uFlow);
    float band = mix(0.6, smoothstep(0.0, 0.12, rise) * (1.0 - smoothstep(0.12, 0.7, rise)), uFlow);
    // (every pow() base clamped: a GPU's sin can come back a hair under -1, and pow() of a negative is NaN; one NaN
    // pixel, spread by the bloom's blur, blacked out the whole frame for anyone standing on a road)
    float streak = pow(max(0.0, 0.5 + 0.5 * sin((u * 7.0 + vSeed) * 6.2832 + sin(v * 4.0 + uT * 1.6 * uFlow + vSeed) * 0.7)), 6.0);
    float a = vK * pow(max(0.0, 1.0 - v), 1.4) * (0.16 + 0.84 * streak * band) * (0.75 + 0.5 * uDark);
    gl_FragColor = vec4(mix(uLime, uWhite, 0.35 + 0.4 * streak) * max(0.0, a), 1.0);
  }`;

export function createCharge({ scene, max = 32 }) {
  const geo = new THREE.CylinderGeometry(0.85, 0.6, 2.1, 24, 1, true).translate(0, 1.05, 0);
  const kA = new THREE.InstancedBufferAttribute(new Float32Array(max), 1), seedA = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
  geo.setAttribute("aK", kA);
  geo.setAttribute("aSeed", seedA);
  const mat = new THREE.ShaderMaterial({
    vertexShader: chargeVert,
    fragmentShader: chargeFrag,
    uniforms: { uT: { value: 0 }, uFlow: { value: 1 }, uDark: { value: 0 }, uLime: { value: lin(PAL.acid) }, uWhite: { value: lin(PAL.white) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.name = "roadCharge";
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const live = new Map(); // id → { k, x, z, at, seen }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), at = new THREE.Vector3();
  let on = true, frame = 0;
  return {
    mesh,
    begin(t, look = { on: true, flow: true }, dark = 0) {
      on = look.on;
      frame++;
      mat.uniforms.uT.value = look.flow ? t % 3600 : 0;
      mat.uniforms.uFlow.value = look.flow ? 1 : 0;
      mat.uniforms.uDark.value = dark;
      mesh.count = 0;
    },
    add(id, p, road, nitro, dt) {
      if (!on || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return; // (a bad position: no NaN matrix)
      if (!(dt >= 0)) dt = 0;
      let c = live.get(id);
      if (!c) live.set(id, (c = { k: 0, x: p.x, z: p.z, seed: (live.size * 0.618) % 1, seen: 0 }));
      // someone else's nitro: going faster than a run can (player.js nitroWalk 14 m/s; the run 8.8)
      const v = dt > 0 ? Math.hypot(p.x - c.x, p.z - c.z) / dt : 0;
      (c.x = p.x), (c.z = p.z), (c.seen = frame);
      const want = road ? ((nitro ?? v > 11) ? 1 : 0.5) : 0;
      // (up in a quarter of a second, down over one)
      c.k = want > c.k ? Math.min(want, c.k + dt * 4) : Math.max(want, c.k - dt);
      if (c.k < 0.01 || mesh.count >= max) return;
      const i = mesh.count++;
      const s = 1 + 0.15 * Math.max(0, c.k - 0.5) * 2;
      m4.compose(at.set(p.x, p.y, p.z), q, sc.set(s, s, s));
      mesh.setMatrixAt(i, m4);
      kA.array[i] = c.k;
      seedA.array[i] = c.seed;
    },
    end() {
      for (const [id, c] of live) if (c.seen !== frame) live.delete(id);
      mesh.visible = mesh.count > 0; // (none in sight: no draw at all)
      if (!mesh.count) return;
      mesh.instanceMatrix.needsUpdate = true;
      kA.needsUpdate = seedA.needsUpdate = true;
    },
  };
}
