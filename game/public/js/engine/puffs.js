// What a moving thing kicks up (UNIVERSE.md §4 "The look"): tire smoke, dust, sand, powder snow, spray, sparks, and the
// marks left on the ground. All moved by the graphics card from where and when each began, so a thousand cost one draw.
//   const P = createPuffs(scene, { n });
//   P.puff(x, y, z, vx, vy, vz, { life, from, to, color, a, drag, g });   P.spark(x, y, z, vx, vy, vz, { life, color });
//   P.update(t, sun)                     (sun: THREE.Color the puffs are lit by; before each frame)
//   const S = createSkids(scene, { n });   S.lay(key, x, y, z, sx, sz, k)   S.lift(key)      (sx, sz: half its width, m)
import * as THREE from "three";

export function createPuffs(scene, { n = 700, sparks = 220 } = {}) {
  const U = { t: { value: 0 }, sun: { value: new THREE.Color("#ffffff") } };
  const attrs = (g, count, spec) => Object.fromEntries(Object.entries(spec).map(([k, s]) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * s), s); a.setUsage(THREE.DynamicDrawUsage), g.setAttribute(k, a); return [k, a]; }));
  const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
  g.setIndex(quad.index), g.setAttribute("position", quad.attributes.position), g.setAttribute("uv", quad.attributes.uv);
  const A = attrs(g, n, { aP: 3, aV: 4, aL: 4, aC: 4 }); // place; velocity + when; life, from, to, drag; color + strength (gravity in the sign of drag's kin below)
  const G = attrs(g, n, { aG: 1 }).aG;
  A.aL.array.fill(0.001);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...U, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) }, fog: true, name: "Puffs",
    vertexShader: `attribute vec3 aP; attribute vec4 aV, aL, aC; attribute float aG; uniform float t; varying vec2 vQ; varying vec4 vC; varying float vS, vH;
      #include <fog_pars_vertex>
      void main() {
        float age = t - aV.w, u = clamp(age / aL.x, 0.0, 1.0), d = max(aL.w, 0.01), k = (1.0 - exp(-d * age)) / d;
        vec3 w = aP + aV.xyz * k + vec3(0.0, -0.5 * aG * age * age, 0.0); float s = mix(aL.y, aL.z, 1.0 - (1.0 - u) * (1.0 - u)), r = fract(aP.x * 3.7 + aP.z * 5.1) * 6.283 + age * (fract(aP.z * 9.3) - 0.5) * 1.6;
        if (age < 0.0 || age >= aL.x) s = 0.0;
        vQ = uv; vC = vec4(aC.rgb, aC.a * smoothstep(0.0, 0.08, u) * (1.0 - u) * (1.0 - 0.5 * u)); vS = fract(aP.x * 7.3 + aP.y + aP.z * 2.9) * 19.0;
        vec4 mvPosition = viewMatrix * vec4(w, 1.0); vec2 q = position.xy * s; mvPosition.xy += vec2(q.x * cos(r) - q.y * sin(r), q.x * sin(r) + q.y * cos(r));
        vec2 o = vec2(q.x * cos(r) - q.y * sin(r), q.x * sin(r) + q.y * cos(r)); vH = w.y - aP.y + 0.1 + o.x * viewMatrix[1][0] + o.y * viewMatrix[1][1]; // (how far over the ground it began on: it thins out into it)
        gl_Position = projectionMatrix * mvPosition; vC.a *= smoothstep(0.4, 1.6, -mvPosition.z);
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform vec3 sun; varying vec2 vQ; varying vec4 vC; varying float vS, vH;
      #include <common>
      #include <fog_pars_fragment>
      float h(vec2 p) { p = fract(p * vec2(123.3, 456.2)); p += dot(p, p + 45.3); return fract(p.x * p.y); }
      float n(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 q = vQ * 2.0 - 1.0; float d = dot(q, q), f = n(vQ * 3.2 + vS) * 0.55 + n(vQ * 7.0 + vS * 2.0) * 0.3 + n(vQ * 15.0 - vS) * 0.15, a = smoothstep(1.0, 0.1, d + (f - 0.5) * 0.9) * (0.45 + 0.75 * f);
        // (its top is lit, its underside in its own shade)
        gl_FragColor = vec4(vC.rgb * sun * (0.8 + 0.5 * (vQ.y * 0.6 + f * 0.4)), a * vC.a * smoothstep(0.0, 0.45, vH)); if (gl_FragColor.a < 0.004) discard;
        #include <fog_fragment>
      }`,
  });
  m.uniforms.t = U.t, m.uniforms.sun = U.sun;
  const puffs = new THREE.Mesh(g, m);
  (puffs.frustumCulled = false), (puffs.renderOrder = 5), (g.instanceCount = n);
  scene.add(puffs);
  // sparks: short streaks along their own way, bright enough to bloom
  const sg = new THREE.InstancedBufferGeometry();
  sg.setIndex(quad.index), sg.setAttribute("position", quad.attributes.position), sg.setAttribute("uv", quad.attributes.uv);
  const B = attrs(sg, sparks, { aP: 3, aV: 4, aC: 4 });
  B.aC.array.fill(0.001);
  const sm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: U.t }, name: "Sparks",
    vertexShader: `attribute vec3 aP; attribute vec4 aV, aC; uniform float t; varying vec4 vC; varying vec2 vQ; void main() { float age = t - aV.w, u = age / aC.a; vec3 v = aV.xyz * exp(-1.4 * age) + vec3(0.0, -9.8 * age, 0.0), w = aP + aV.xyz * (1.0 - exp(-1.4 * age)) / 1.4 - vec3(0.0, 4.9 * age * age, 0.0); w.y = max(w.y, aP.y - 0.35);
      vec3 a = (viewMatrix * vec4(w, 1.0)).xyz, b = (viewMatrix * vec4(w + v * 0.022, 1.0)).xyz; vec2 d = normalize(b.xy - a.xy + 1e-5), s = vec2(-d.y, d.x); vec3 p = mix(a, b, uv.x); p.xy += s * position.y * 0.022; vQ = uv; vC = vec4(aC.rgb, age < 0.0 || u > 1.0 ? 0.0 : (1.0 - u) * (1.0 - u)); gl_Position = vC.a > 0.0 ? projectionMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: "varying vec4 vC; varying vec2 vQ; void main() { float a = smoothstep(0.0, 0.5, vQ.y) * smoothstep(1.0, 0.5, vQ.y); gl_FragColor = vec4(vC.rgb * vC.a * a * 5.0, 1.0); }",
  });
  const sparkMesh = new THREE.Mesh(sg, sm);
  (sparkMesh.frustumCulled = false), (sparkMesh.renderOrder = 6), (sg.instanceCount = sparks);
  scene.add(sparkMesh);
  let i = 0, j = 0, dirty = false, dirtyS = false;
  const c = new THREE.Color();
  return {
    puff(x, y, z, vx, vy, vz, { life = 1.2, from = 0.4, to = 2.4, color = "#dcdcdc", a = 0.5, drag = 1.6, g: grav = -0.3 } = {}) {
      A.aP.setXYZ(i, x, y, z), A.aV.setXYZW(i, vx, vy, vz, U.t.value), A.aL.setXYZW(i, life, from, to, drag), c.set(color), A.aC.setXYZW(i, c.r, c.g, c.b, a), G.setX(i, grav);
      (i = (i + 1) % n), (dirty = true);
    },
    spark(x, y, z, vx, vy, vz, { life = 0.5, color = "#ffc46a" } = {}) {
      B.aP.setXYZ(j, x, y, z), B.aV.setXYZW(j, vx, vy, vz, U.t.value), c.set(color), B.aC.setXYZW(j, c.r, c.g, c.b, life);
      (j = (j + 1) % sparks), (dirtyS = true);
    },
    update(t, sun = null) {
      U.t.value = t;
      if (sun) U.sun.value.copy(sun);
      if (dirty) { for (const k of [A.aP, A.aV, A.aL, A.aC, G]) k.needsUpdate = true; dirty = false; }
      if (dirtyS) { for (const k of [B.aP, B.aV, B.aC]) k.needsUpdate = true; dirtyS = false; }
    },
    dispose() { scene.remove(puffs, sparkMesh), g.dispose(), sg.dispose(), m.dispose(), sm.dispose(); },
  };
}

/** Marks on the ground: each key's own trail of flat pieces, the oldest worn away as new ones are laid. */
export function createSkids(scene, { n = 1400, color = "#0b0b0d", opacity = 0.62 } = {}) {
  const pos = new Float32Array(n * 12), al = new Float32Array(n * 4), uv = new Float32Array(n * 8), idx = new Uint32Array(n * 6), g = new THREE.BufferGeometry();
  for (let k = 0; k < n; k++) idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3], k * 6), uv.set([0, 0, 1, 0, 0, 1, 1, 1], k * 8);
  const P = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), L = new THREE.BufferAttribute(al, 1).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("position", P), g.setAttribute("aA", L), g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)), g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, side: THREE.DoubleSide, fog: true, name: "Skids",
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), c: { value: new THREE.Color(color) }, o: { value: opacity } },
    vertexShader: "attribute float aA; varying float vA; varying vec2 vQ; varying vec3 vG;\n#include <fog_pars_vertex>\nvoid main() { vA = aA; vQ = uv; vG = position; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}",
    fragmentShader: "varying float vA; varying vec2 vQ; varying vec3 vG; uniform vec3 c; uniform float o;\n#include <fog_pars_fragment>\nfloat h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nvoid main() { float e = smoothstep(0.0, 0.16, vQ.x) * smoothstep(1.0, 0.84, vQ.x), r = 0.72 + 0.28 * step(0.24, abs(fract(vQ.x * 4.0) - 0.5) * 2.0); gl_FragColor = vec4(c, vA * e * r * o * (0.75 + 0.35 * h(floor(vG.xz * 28.0)))); if (gl_FragColor.a < 0.01) discard;\n#include <fog_fragment>\n}",
  });
  const mesh = new THREE.Mesh(g, m), last = new Map();
  (mesh.frustumCulled = false), (mesh.renderOrder = 1);
  scene.add(mesh);
  let k = 0;
  return {
    mesh,
    lay(key, x, y, z, sx, sz, a = 1) {
      const p = last.get(key), q = { x, y, z, sx, sz, a };
      if (!p) return void last.set(key, { ...q, a: 0 });
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < 0.22) return;
      if (d < 3) {
        pos.set([p.x - p.sx, p.y, p.z - p.sz, p.x + p.sx, p.y, p.z + p.sz, x - sx, y, z - sz, x + sx, y, z + sz], k * 12), al.set([p.a, p.a, a, a], k * 4);
        // (the oldest fade out before they're used again)
        for (let f = 1; f <= 40; f++) { const j = ((k + f) % n) * 4; for (let v = 0; v < 4; v++) al[j + v] *= 0.975; }
        (k = (k + 1) % n), (P.needsUpdate = L.needsUpdate = true);
      } else q.a = 0;
      last.set(key, q);
    },
    lift: (key) => last.delete(key),
    clear() { last.clear(), al.fill(0), (L.needsUpdate = true); },
    look(c, o) { m.uniforms.c.value.set(c), (m.uniforms.o.value = o); },
    dispose() { scene.remove(mesh), g.dispose(), m.dispose(); },
  };
}
