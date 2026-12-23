// The water in the air at a surf spot: the fan off your rail, the lip's mist blown back by the wind, the burst where it
// lands, the whitewater's fume, the splash of a landing. One pool, moved by the graphics card from where and when each
// began: drops drawn out along their own way, as fast water looks, and mist in soft torn puffs the sun shines through;
// and the board's wake: a ribbon of foam that stays with the water, so a wall drags your old line up and over with it.
// (Sendy Universe's surf throws the same: meta/surf/index.js.)
import * as THREE from "three";
import { noiseTexture } from "./sky.js";

const AIR = { drop: [0.9, 0.85], mist: [2.2, 0.12] }; // drag (1/s) and its share of gravity
export function createSpray({ look, tier = 2, reduced = false }) {
  const N = tier >= 3 ? 9000 : tier === 2 ? 4800 : 1500, thick = reduced ? 0.35 : tier >= 3 ? 1.7 : tier === 2 ? 1.2 : 1;
  const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
  g.setIndex(quad.index), g.setAttribute("position", quad.attributes.position);
  const attr = (n, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * n), n).setUsage(THREE.DynamicDrawUsage); return g.setAttribute(k, a), a; };
  const P = attr(3, "aP"), V = attr(4, "aV"), L = attr(4, "aL"); // place; way (m/s) and when; size (m), life (s), strength, 1 mist
  for (let i = 0; i < N; i++) L.setXYZW(i, 0, 0.001, 0, 0), V.setW(i, -99);
  g.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, name: "Spray",
    uniforms: {
      uT: { value: 0 }, uG: { value: 9.81 }, uPx: { value: 700 }, uNoise: { value: noiseTexture() },
      uCol: { value: new THREE.Color(look.foam).multiply(new THREE.Color(look.zenith).multiplyScalar(0.5).add(new THREE.Color(look.horizon).multiplyScalar(0.55)).add(new THREE.Color(look.sunColor).multiplyScalar(look.sunPower * 0.12))) },
      uSunC: { value: new THREE.Color(look.sunColor).multiplyScalar(look.sunPower * 0.42) },
      uSun: { value: new THREE.Vector3(...look.sun).normalize() },
      uGlow: { value: new THREE.Color(look.glow).multiplyScalar(look.bio ? 0.8 : 0) },
    },
    vertexShader: `attribute vec3 aP; attribute vec4 aV, aL; uniform float uT, uG, uPx; uniform vec3 uSun; varying vec2 vQ; varying vec4 vK; varying vec3 vS; varying float vR;
      void main() {
        float age = uT - aV.w, u = age / aL.y, mist = aL.w, d = mix(${AIR.drop[0].toFixed(2)}, ${AIR.mist[0].toFixed(2)}, mist), e = exp(-d * age);
        vec3 G = vec3(0.0, -uG * mix(${AIR.drop[1].toFixed(2)}, ${AIR.mist[1].toFixed(2)}, mist) / d, 0.0), v = (aV.xyz - G) * e + G, w = aP + (aV.xyz - G) * (1.0 - e) / d + G * age;
        vec4 mv = modelViewMatrix * vec4(w, 1.0); vec3 vv = mat3(modelViewMatrix) * v;
        float far = -mv.z, px = far / uPx, fade = min(1.0, (1.0 - u) * 2.2) * min(1.0, u * mix(9.0, 5.0, mist) + mix(0.25, 0.0, mist)), a = aL.z * fade, turn = fract(aP.x * 3.7 + aP.z * 5.1 + aV.w) * 6.283;
        vec2 q = position.xy, o;
        if (mist > 0.5) {
          float s = aL.x * (1.0 + u * 2.6), c = cos(turn + age * 0.5), n = sin(turn + age * 0.5); o = vec2(q.x * c - q.y * n, q.x * n + q.y * c) * s; a *= smoothstep(0.6, 3.0, far); mv.xyz *= 1.0 - min(s * 0.55 / max(far, 0.5), 0.45); o *= 1.0 - min(s * 0.55 / max(far, 0.5), 0.45); // (drawn a little nearer than it is: it never cuts a line across the water behind it)
        } else {
          // (a drop is drawn as long as it moves while a shutter is open, and never thinner than the screen can show: it goes faint instead)
          vec2 t = vv.xy / max(length(vv.xy), 1e-3), c = vec2(-t.y, t.x); float wd = aL.x * 0.42 * (1.0 - 0.45 * u), thin = max(wd, px * 1.15), ln = thin + length(vv.xy) * 0.013;
          o = t * q.y * ln + c * q.x * thin; a *= min(1.0, wd / thin) * smoothstep(0.25, 0.9, far);
        }
        if (u < 0.0 || u >= 1.0 || a < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        mv.xy += o; gl_Position = projectionMatrix * mv; vQ = q * 2.0; vR = turn; vK = vec4(a, mist, u, pow(max(0.0, dot(normalize(w - cameraPosition), uSun)), 5.0)); vS = mat3(viewMatrix) * uSun;
      }`,
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uCol, uSunC, uGlow; varying vec2 vQ; varying vec4 vK; varying vec3 vS; varying float vR;
      void main() {
        float d = length(vQ), a; vec3 c;
        if (vK.y > 0.5) {
          vec2 q = vQ * 0.09 + vR * vec2(0.37, 0.71); q += (texture2D(uNoise, q * 1.7).rg - 0.5) * 0.09; float f = texture2D(uNoise, q * vec2(1.0, 1.9)).b * 0.5 + texture2D(uNoise, q * vec2(2.6, 5.2) + 0.2).b * 0.32 + texture2D(uNoise, q * vec2(7.0, 11.0) + 0.6).b * 0.18;
          float m = 1.0 - smoothstep(0.0, 1.0, d); a = m * sqrt(m) * smoothstep(0.26 + 0.18 * vK.z, 0.92, f) * vK.x * ${look.bio ? "1.15" : "1.75"}; // (no bright heart: puffs that overlap read as one veil)
          vec3 n = normalize(vec3(vQ + (f - 0.5) * 0.8, 0.8)); float lit = clamp(0.5 + 0.55 * dot(n, vS), 0.0, 1.0);
          c = uCol * (0.78 + 0.3 * f) + uSunC * (0.34 * lit * (0.6 + 0.8 * f) + vK.w * 1.5 * (1.15 - f));
        } else {
          a = smoothstep(1.0, 0.35, d) * vK.x; c = uCol * (0.8 + 0.25 * vQ.x) + uSunC * (0.42 * smoothstep(0.9, 0.0, d) + vK.w * 1.3); c /= max(1.0, max(c.r, max(c.g, c.b)) / 1.5);
        }
        if (a < 0.004) discard;
        gl_FragColor = vec4(c + uGlow * (1.0 - 0.8 * vK.y), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const col0 = mat.uniforms.uCol.value.clone(), sun0 = mat.uniforms.uSunC.value.clone();
  const pts = new THREE.Mesh(g, mat);
  pts.name = "surfing-spray";
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  let next = 0, from = N, to = -1;
  /** One drop: at (x, y, z), going (vx, vy, vz), s m across, for l s, a its strength, k 0 a drop, 1 mist (it hangs). */
  function drop(x, y, z, vx, vy, vz, s, l, a = 0.6, k = 0) {
    const i = next;
    next = (next + 1) % N;
    P.setXYZ(i, x, y, z), V.setXYZW(i, vx, vy, vz, mat.uniforms.uT.value), L.setXYZW(i, s, l, a, k > 0.5 ? 1 : 0);
    (from = Math.min(from, i)), (to = Math.max(to, i));
  }
  const R = () => Math.random() - 0.5;
  return {
    points: pts,
    drop,
    /** n drops round (x, y, z), thrown along (vx, vy, vz), spread m/s apart. */
    burst(n, x, y, z, vx, vy, vz, { spread = 1.4, size: s = 0.16, life: l = 0.8, a = 0.5, mist = 0, box = 0.3 } = {}) {
      const m = n * thick, top = tier >= 3 ? 900 : 400;
      for (let i = 0; i < m || Math.random() < m - i; i++) {
        if (i > top) break;
        const f = 0.55 + Math.random() * 0.75, mi = Math.random() < mist;
        drop(x + R() * box, y + R() * box * 0.6, z + R() * box, vx * f + R() * spread, vy * f + R() * spread, vz * f + R() * spread, s * (mi ? 4 : 0.62) * (0.4 + 1.2 * Math.random() ** 2), l * (0.6 + Math.random() * 0.8), a * (mi ? 0.2 : 1), mi ? 1 : 0);
        if (i >= m) break;
      }
    },
    update(dt, grav = 9.81, px = 700) {
      const U = mat.uniforms;
      (U.uT.value += dt), (U.uG.value = grav), (U.uPx.value = px);
      if (to < 0) return;
      for (const A of [P, V, L]) A.clearUpdateRanges(), A.addUpdateRange(from * A.itemSize, (to - from + 1) * A.itemSize), (A.needsUpdate = true);
      (from = N), (to = -1);
    },
    dispose() {
      pts.removeFromParent();
      g.dispose(), quad.dispose(), mat.dispose();
    },
    /** Lit by a scene's own light (engine/cinema.js): the sun's color as it falls, the sky's, and where the sun is. */
    lit(sun, sky, dir) {
      mat.uniforms.uSunC.value.copy(sun0.copy(sun)), mat.uniforms.uCol.value.copy(col0.set(look.foam).multiply(sky)), mat.uniforms.uSun.value.copy(dir);
    },
    /** By the light where it is: 1 as made, less at night (the Universe's own day and night: meta/surf/index.js). */
    tint(k) {
      mat.uniforms.uCol.value.copy(col0).multiplyScalar(k);
      mat.uniforms.uSunC.value.copy(sun0).multiplyScalar(k);
    },
  };
}

/** A board's wake: a strip of foam laid behind it, each piece of it carried by the water it lies on. */
export function createWake({ look, len = 46 }) {
  const pos = new Float32Array(len * 2 * 3), al = new Float32Array(len * 2), wide = new Float32Array(len * 2), ix = [];
  for (let i = 0; i < len - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  const side = new Float32Array(len * 2).map((_, i) => (i % 2 ? 1 : -1)), run = new Float32Array(len * 2);
  const g = new THREE.BufferGeometry(), live = (a, n) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("position", live(pos, 3)), g.setAttribute("aA", live(al, 1)), g.setAttribute("aR", live(run, 1)), g.setAttribute("aW", live(wide, 1));
  g.setAttribute("aE", new THREE.BufferAttribute(side, 1));
  g.setIndex(ix);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, name: "Wake",
    uniforms: { uNoise: { value: noiseTexture() }, uCol: { value: new THREE.Color(look.foam).multiplyScalar(0.82 - 0.35 * (look.night ?? 0)) }, uGlow: { value: new THREE.Color(look.glow).multiplyScalar(look.bio ? 0.4 : 0) } },
    // (its foam is measured in meters, however wide the ribbon has spread: boiling white behind the tail, lace as it ages)
    vertexShader: `attribute float aA, aE, aR, aW; varying float vA, vE; varying vec2 vR; void main() { vA = aA; vE = aE; vR = vec2(aR, aE * aW); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; vec4 q = projectionMatrix * vec4(mv.xyz * (1.0 - min(0.4 / max(-mv.z, 0.6), 0.4)), 1.0); gl_Position.z = q.z / q.w * gl_Position.w; }`, // (its depth a hand nearer than it is: the wave's own coarser faces never cut its edge into teeth)
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uCol, uGlow; varying float vA, vE; varying vec2 vR;
      void main() {
        vec2 p = vR + (texture2D(uNoise, vR * 0.11).rg - 0.5) * 0.9 + (texture2D(uNoise, vR * 0.53).rg - 0.5) * 0.3;
        float l = texture2D(uNoise, p * 0.13).a * 0.42 + texture2D(uNoise, p * 0.36 + 0.3).a * 0.36 + texture2D(uNoise, p * 0.95).a * 0.24 + texture2D(uNoise, p * 0.5).b * 0.32, b = texture2D(uNoise, p * 2.6).a, e = 1.0 - abs(vE), k = smoothstep(0.42, 1.0, vA);
        float a = smoothstep(0.0, 0.5, e + (l - 0.5) * 0.5) * smoothstep(1.0 - 0.52 * vA, 1.3 - 0.52 * vA, l + 0.22 * k + 0.16 * abs(vE)) * smoothstep(0.0, 0.16, vA) * (0.72 + 0.28 * max(k, b)); if (a < 0.01) discard;
        vec2 h = texture2D(uNoise, p * 0.7).rg - 0.5; gl_FragColor = vec4(uCol * (0.86 + 0.5 * h.x + 0.24 * (l - 0.5)) + uGlow, a * 0.95);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = "surfing-wake";
  return {
    mesh, len, pos, al, run, uniforms: mat.uniforms,
    touch() {
      for (let i = 0; i < len; i++) { const j = i * 6; wide[i * 2] = wide[i * 2 + 1] = 0.5 * Math.hypot(pos[j + 3] - pos[j], pos[j + 4] - pos[j + 1], pos[j + 5] - pos[j + 2]); }
      for (const k of ["position", "aA", "aR", "aW"]) g.attributes[k].needsUpdate = true;
    },
    dispose: () => (mesh.removeFromParent(), g.dispose(), mat.dispose()),
  };
}
