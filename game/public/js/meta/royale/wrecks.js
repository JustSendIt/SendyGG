// A broken-down vehicle in Send Royale (owner, 2026-12-27: riding gives you a 100 shield; at nothing it "should break down
// and stop working and starts to catch on fire", and 30 seconds later it explodes): flames and smoke that grow as its time
// runs out, the seconds over it, a red ring on the ground as wide as its blast, and the blast. The rules and the numbers
// are the server's (meta/royale-match.mjs wreck; rules.js VEHICLE).
//
//   const wrecks = createWrecks({ meta, scene, map, H, low })
//   wrecks.light(id, { x, y, z, yaw, kind }, boomAt, mine)   it burns from now, till boomAt on the match's clock (mine: you
//     were on it)
//   wrecks.out(id)                          it's gone;  wrecks.clear()   all of them
//   wrecks.blast({ x, y, z })               it goes up: flash, wreckage, a ring along the ground, the camera
//   wrecks.has(id);  wrecks.update(dt, t, T, still)   T: the match's clock;  wrecks.dispose()
import * as THREE from "three";
import { HULL, VEHICLE } from "./rules.js";
import { landRing } from "./sight.js";
import { haptic } from "./haptics.js";
import { Chip } from "../sounds.js";

const MOST = 8, RED = "#ff4a3d"; // (as many burn on the screen at once, the nearest first)
const SEE = 70, HEAR = 45; // m

// the fire's crackle, the seconds going by, what's left coming down
Chip.define("royaleFire", (c, o) => {
  Chip.noise(c, o, { d: 0.5, g: 0.02, hp: 220 });
  for (let k = 0; k < 3; k++) Chip.noise(c, o, { at: Math.random() * 0.4, d: 0.02, g: 0.05, hp: 1800 + Math.random() * 2400 });
});
Chip.define("royaleFuse", (c, o, { k = 0 } = {}) => Chip.voice(c, o, { type: "triangle", f0: 880 + 440 * k, f1: 880 + 440 * k, d: 0.07, g: 0.06 }));

/** A cloud of billboards round each burning vehicle, all in one draw: its motion is the shader's, from its seed and the clock. */
function cloud(per, smoke) {
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
  g.index = q.index;
  g.setAttribute("position", q.attributes.position), g.setAttribute("uv", q.attributes.uv);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(MOST * per * 4), 4), box = new THREE.InstancedBufferAttribute(new Float32Array(MOST * per * 4), 4), end = new THREE.InstancedBufferAttribute(new Float32Array(MOST * per), 1);
  g.setAttribute("aAt", at), g.setAttribute("aBox", box), g.setAttribute("aEnd", end);
  g.instanceCount = 0;
  const m = new THREE.ShaderMaterial({
    name: smoke ? "royale-smoke" : "royale-flames", transparent: true, depthWrite: false, toneMapped: false, blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uM: { value: 0 }, uLit: { value: 1 } },
    // aAt: where, and its seed; aBox: how wide, long and tall the vehicle is, and its heading; aEnd: when it blows
    vertexShader: /* glsl */ `
      attribute vec4 aAt, aBox; attribute float aEnd; uniform float uT, uM; varying vec2 vU; varying float vL, vS, vN;
      float h(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
      void main() {
        float s = aAt.w, hot = clamp(1.0 - (aEnd - uM) / ${VEHICLE.fuse.toFixed(1)}, 0.0, 1.0), big = max(0.75, sqrt(aBox.x * aBox.y) * 0.5), turn = uT * ${smoke ? "(0.15 + 0.08 * h(s + 2.0))" : "(0.9 + 0.8 * h(s + 2.0))"} + h(s + 5.0);
        float life = fract(turn), r = s + floor(turn) * 17.0;
        vec2 o = (vec2(h(r), h(r + 1.0)) - 0.5) * aBox.xy * ${smoke ? "0.6" : "vec2(1.0, 0.92)"};
        vec3 c = aAt.xyz + vec3(o.x * cos(aBox.w) + o.y * sin(aBox.w), aBox.z * ${smoke ? "0.9 + life * (5.5 + 3.0 * hot)" : "(0.35 + 0.35 * h(r + 4.0)) + life * (0.7 + 1.2 * hot) * big"}, o.y * cos(aBox.w) - o.x * sin(aBox.w));
        c.x += ${smoke ? "life * life * 2.2" : "0.14 * sin(uT * 6.0 + s) * life"};
        float size = big * ${smoke ? "(0.9 + 2.3 * life) * (0.8 + 0.5 * hot)" : "(0.95 + 0.65 * h(r + 3.0)) * (0.75 + 0.75 * hot) * (1.0 - 0.55 * life)"};
        vec4 v = viewMatrix * vec4(c, 1.0);
        v.z += ${smoke ? "0.2" : "0.5"}; // (toward you: out of the metal it burns on)
        v.xy += position.xy * vec2(size, size * ${smoke ? "1.0" : "1.7"});
        vU = uv * 2.0 - 1.0; vL = life; vS = s; vN = smoothstep(1.0, 4.5, -v.z); // (never a sheet of it over your eyes)
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: smoke
      ? /* glsl */ `
      uniform float uLit; varying vec2 vU; varying float vL, vS, vN;
      void main() {
        float d = length(vU + 0.16 * vec2(sin(vU.y * 5.0 + vS), cos(vU.x * 4.0 + vS * 2.0))), a = smoothstep(1.0, 0.1, d) * smoothstep(0.0, 0.1, vL) * (1.0 - vL * vL);
        gl_FragColor = vec4(mix(vec3(0.035, 0.03, 0.03), vec3(0.22, 0.21, 0.21), vL) * uLit, 0.8 * a * vN);
      }`
      : /* glsl */ `
      varying vec2 vU; varying float vL, vS, vN; uniform float uT;
      void main() {
        vec2 p = vU; p.x += 0.22 * sin(p.y * 4.0 - uT * 9.0 + vS) * (p.y * 0.5 + 0.5);
        float w = mix(0.85, 0.12, smoothstep(-0.7, 1.0, p.y)), body = smoothstep(w, w * 0.15, abs(p.x)) * smoothstep(-1.0, -0.55, p.y) * smoothstep(1.0, 0.1, p.y);
        float a = body * smoothstep(0.0, 0.1, vL) * (1.0 - vL * vL) * vN;
        vec3 c = mix(vec3(1.0, 0.24, 0.04), vec3(1.0, 0.78, 0.3), smoothstep(0.25, 0.9, body)); c = mix(c, vec3(1.0, 0.95, 0.8), smoothstep(0.8, 1.0, body) * (1.0 - vL));
        gl_FragColor = vec4(c * 1.5 * a, a);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  (mesh.frustumCulled = false), (mesh.renderOrder = smoke ? 6 : 7), (mesh.visible = false);
  return {
    mesh, m,
    /** Which vehicles it's round now: [{ x, y, z, yaw, size: [w, l, tall], boomAt, seed }]. */
    set(list) {
      list.forEach((w, i) => { for (let k = 0; k < per; k++) at.setXYZW(i * per + k, w.x, w.y, w.z, w.seed + k * 1.37), box.setXYZW(i * per + k, w.size[0] * 2, w.size[1] * 2, w.size[2], w.yaw), end.setX(i * per + k, w.boomAt); });
      (at.needsUpdate = box.needsUpdate = end.needsUpdate = true), (g.instanceCount = list.length * per), (mesh.visible = list.length > 0);
    },
  };
}

/** The blast: a ball of fire that boils up and out as far as it hurts, and turns to smoke. One draw; its age is all that moves it. */
const BURST_S = 2.2;
function burst(n) {
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1), rand = new Float32Array(n * 4);
  g.index = q.index;
  g.setAttribute("position", q.attributes.position), g.setAttribute("uv", q.attributes.uv);
  for (let i = 0; i < n * 4; i++) rand[i] = Math.random();
  g.setAttribute("aR", new THREE.InstancedBufferAttribute(rand, 4));
  g.instanceCount = n;
  const m = new THREE.ShaderMaterial({
    name: "royale-burst", transparent: true, depthWrite: false, toneMapped: false, premultipliedAlpha: true,
    uniforms: { uA: { value: 0 }, uP: { value: new THREE.Vector3() }, uLit: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 aR; uniform float uA; uniform vec3 uP; varying vec2 vU; varying float vK, vS, vN;
      void main() {
        float a = 6.2831853 * aR.x, up = aR.y, out1 = 1.0 - exp(-uA * (5.0 + 3.0 * aR.w)), R = ${(VEHICLE.blast * 0.62).toFixed(2)};
        vec3 c = uP + vec3(cos(a) * sqrt(1.0 - up * up), up * 0.85, sin(a) * sqrt(1.0 - up * up)) * R * sqrt(aR.z) * out1;
        c.y += 0.2 + uA * (0.8 + 2.4 * aR.w);
        float size = (2.4 + 3.2 * aR.w) * (0.45 + 0.85 * out1 + 0.35 * uA);
        vec4 v = viewMatrix * vec4(c, 1.0);
        float t = 6.2831853 * aR.z + uA * (aR.x - 0.5);
        v.xy += mat2(cos(t), sin(t), -sin(t), cos(t)) * position.xy * size;
        vU = uv * 2.0 - 1.0; vS = aR.x * 40.0; vK = clamp(uA / (${BURST_S.toFixed(1)} * (0.55 + 0.45 * aR.w)), 0.0, 1.0); vN = smoothstep(1.5, 6.0, -v.z);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLit; varying vec2 vU; varying float vK, vS, vN;
      void main() {
        vec2 p = vU + 0.2 * vec2(sin(vU.y * 5.0 + vS), cos(vU.x * 4.0 + vS * 1.7));
        float d = length(p), body = smoothstep(1.0, 0.15, d), hot = smoothstep(0.42, 0.0, vK) * smoothstep(1.0, 0.1, d + vK), fade = 1.0 - smoothstep(0.45, 1.0, vK);
        vec3 fire = mix(vec3(1.0, 0.22, 0.03), vec3(1.0, 0.85, 0.45), smoothstep(0.3, 1.0, hot)) * 1.7;
        float a = body * fade * 0.85;
        gl_FragColor = vec4(vec3(0.1, 0.09, 0.085) * uLit * a * (1.0 - hot) + fire * hot * body, a) * vN;
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  (mesh.frustumCulled = false), (mesh.renderOrder = 8), (mesh.visible = false);
  return { mesh, m };
}

export function createWrecks({ meta, scene, map, H, low = false }) {
  const { player } = meta, list = new Map(), group = new THREE.Group();
  group.name = "royale-wrecks";
  scene.add(group);
  const flames = cloud(low ? 9 : 16, false), smoke = cloud(low ? 6 : 11, true);
  group.add(smoke.mesh, flames.mesh);
  const ball = burst(low ? 18 : 40);
  group.add(ball.mesh);
  ball.m.uniforms.uLit.value = smoke.m.uniforms.uLit.value = meta.landSky?.day > 0.5 ? 1 : 0.5;
  // the blast's own: wreckage thrown up, and a ring of air along the ground
  const BITS = low ? 14 : 26, bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.07, 0.24), new THREE.MeshStandardMaterial({ color: "#221d1c", roughness: 0.8, metalness: 0.4, emissive: "#ff5a1c", emissiveIntensity: 0.5 }), BITS);
  (bits.visible = false), (bits.frustumCulled = false);
  const bit = Array.from({ length: BITS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1 }));
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffd9a0", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  wave.visible = false;
  group.add(bits, wave);
  let bitT = 9, shown = "", fireT = 0;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3();
  const far = (w) => Math.hypot(w.x - player.pos.x, w.y - player.pos.y, w.z - player.pos.z);

  return {
    has: (id) => list.has(id),
    light(id, p, boomAt, mine = false) {
      if (list.has(id)) return void ((list.get(id).boomAt = boomAt), (shown = ""));
      const el = Object.assign(document.createElement("b"), { className: "ry-fuse" }), at = new THREE.Vector3(p.x, p.y, p.z);
      const tag = meta.labels?.add({ anchor: at, el, y: 2.9, far: SEE, priority: 5 });
      if (tag) tag.force = true;
      list.set(id, { yaw: 0, ...p, size: HULL[p.kind] ?? HULL.car, boomAt, mine, seed: 1 + ((list.size * 7.3 + p.x) % 50), el, tag, ring: null, beep: 0, n: -1 });
    },
    out(id) {
      const w = list.get(id);
      if (!w) return;
      w.tag?.remove();
      if (w.ring) group.remove(w.ring), w.ring.geometry.dispose(), w.ring.material.dispose();
      list.delete(id);
    },
    clear() { for (const id of [...list.keys()]) this.out(id); },
    blast(p) {
      const d = far(p), g = Math.max(map.SEA_Y, map.heightAt(p.x, p.z));
      bitT = 0;
      for (const b of bit) {
        const a = Math.random() * 6.283, s = 3 + Math.random() * 8;
        b.p.set(p.x, p.y, p.z), b.v.set(Math.cos(a) * s, 5 + Math.random() * 9, Math.sin(a) * s), b.r.set(a, s, 0), b.w.set(Math.random() * 14 - 7, Math.random() * 14 - 7, 0), (b.s = 0.5 + Math.random() * 1.3);
      }
      wave.position.set(p.x, g + 0.25, p.z);
      ball.m.uniforms.uP.value.set(p.x, p.y, p.z);
      if (d < 60) meta.cam.shake?.(0.9 * (1 - d / 60), matchMedia("(prefers-reduced-motion: reduce)").matches), haptic("boom", 2.5 * (1 - d / 60));
    },
    update(dt, t, T, still) {
      if (list.size) {
        const near = [...list.values()].map((w) => ((w.d = far(w)), w)).sort((a, b) => a.d - b.d).slice(0, MOST), key = near.map((w) => w.seed).join();
        if (key !== shown) (shown = key), flames.set(near), smoke.set(near);
        for (const c of [flames, smoke]) (c.m.uniforms.uT.value = still ? t * 0.35 : t), (c.m.uniforms.uM.value = T);
        let danger = null;
        for (const w of list.values()) {
          const left = Math.max(0, w.boomAt - T), n = Math.ceil(left), last = left < 6;
          if (n !== w.n) (w.n = n), (w.el.textContent = `🔥 ${n}`), w.el.classList.toggle("last", last);
          // the ring: how far the blast reaches, for whoever's near enough to care
          if (w.d < 45 && !w.ring) (w.ring = landRing(map, RED, 0.45, 1)), w.ring.userData.lay(w.x, w.z, VEHICLE.blast, 0.4, 5, 0.18), (w.ring.renderOrder = 2.6), group.add(w.ring);
          if (w.ring) (w.ring.visible = w.d < 45), (w.ring.material.opacity = still ? 0.9 : 0.78 + 0.22 * Math.sin(t * (last ? 16 : 5)));
          if (w.d < HEAR && (w.beep -= dt) <= 0) (w.beep = last ? 0.35 : 1), Chip.play("royaleFuse", { at: { x: w.x, y: w.y + 1, z: w.z }, ref: 6, range: HEAR, k: last ? 1 : 0 });
          if (w.d < VEHICLE.blast + 1 && (!danger || left < danger.left)) danger = { left, n, down: w.mine && left > VEHICLE.fuse - 4 };
        }
        if ((fireT -= dt) <= 0 && near[0].d < 30) (fireT = 0.42), Chip.play("royaleFire", { at: { x: near[0].x, y: near[0].y + 1, z: near[0].z }, ref: 4, range: 30 });
        H.fire(danger ? danger.n : null, danger?.down);
      } else if (shown) (shown = ""), flames.set([]), smoke.set([]), H.fire(null);
      // the blast settling
      if (bitT < 2.4) {
        bitT += dt;
        (ball.mesh.visible = bitT < BURST_S), (ball.m.uniforms.uA.value = bitT);
        bits.visible = bitT < 2.4;
        bit.forEach((b, i) => {
          b.v.y -= 22 * dt, b.p.addScaledVector(b.v, dt), (b.r.x += b.w.x * dt), (b.r.y += b.w.y * dt);
          const g = Math.max(map.SEA_Y - 1, map.heightAt(b.p.x, b.p.z)) + 0.05;
          if (b.p.y < g) (b.p.y = g), b.v.set(b.v.x * 0.4, -b.v.y * 0.25, b.v.z * 0.4), b.w.multiplyScalar(0.4);
          bits.setMatrixAt(i, M4.compose(b.p, Q.setFromEuler(b.r), V.setScalar(b.s * Math.min(1, (2.4 - bitT) * 2))));
        });
        bits.instanceMatrix.needsUpdate = true;
        const k = Math.min(1, bitT / 0.5);
        (wave.visible = k < 1), wave.scale.setScalar(1 + VEHICLE.blast * 1.05 * Math.sqrt(k)), (wave.material.opacity = 0.7 * (1 - k));
      }
    },
    dispose() {
      for (const w of list.values()) w.tag?.remove(), w.ring?.geometry.dispose(), w.ring?.material.dispose();
      list.clear();
      H.fire(null);
      scene.remove(group);
      for (const c of [flames, smoke, ball]) c.mesh.geometry.dispose(), c.m.dispose();
      for (const m of [bits, wave]) m.geometry.dispose(), m.material.dispose();
    },
  };
}
