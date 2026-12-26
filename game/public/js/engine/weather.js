// What falls through the air and hangs in the night sky (UNIVERSE.md §4 "The look"), all of it moved by the card:
//   const F = createFall(root, { rain, n, wind, fall, px });   F.update(t, eye)
//   const A = createAurora(root, { curtains, bearing });       A.update(t)
import * as THREE from "three";
import { lehmer as rngOf } from "../helpers.js";

/** Rain in streaks, or snow drifting: a box of it that goes with your eye. wind: m/s across; fall: m/s down (snow; less than 0: embers going up, in their own color). */
export function createFall(root, { rain = false, n = 4000, wind = 0.6, fall = 1.5, px = 1, size = 1, color = "#f2f7ff" } = {}) {
  const r = rngOf(4), p = [], e = [];
  for (let k = 0; k < n; k++) { const q = [r() * 60, r() * 34, r() * 60]; if (rain) p.push(...q, ...q), e.push(0, 1); else p.push(...q), e.push(r()); }
  const g = new THREE.BufferGeometry(), U = { t: { value: 0 }, eye: { value: new THREE.Vector3() }, px: { value: px }, uW: { value: new THREE.Vector3(wind, -fall, size) }, uC: { value: new THREE.Color(color) } };
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)), g.setAttribute("aE", new THREE.Float32BufferAttribute(e, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: U, name: rain ? "Rain" : "Snowfall",
    vertexShader: `attribute float aE; uniform float t, px; uniform vec3 eye, uW; varying float vA; void main() { vec3 B = vec3(60.0, 34.0, 60.0), q = position; float f = ${rain ? "0.86 + 0.3 * fract(position.x * 7.1)" : "0.7 + 0.6 * aE"};
      q += ${rain ? "vec3(1.6, -24.0, 0.8) * t * f" : "vec3(0.8 * sin(t * 0.7 * f + position.z) + uW.x * t, uW.y * t * f, 0.7 * cos(t * 0.6 * f + position.x))"}; q = mod(q - eye, B) - B * 0.5; vec3 w = eye + q; ${rain ? "w += vec3(0.05, 0.72, 0.03) * aE * -1.0;" : ""}
      vec4 mv = viewMatrix * vec4(w, 1.0); float d = -mv.z; vA = smoothstep(29.0, 16.0, length(q)) * smoothstep(0.6, 2.4, d); gl_Position = projectionMatrix * mv; ${rain ? "" : "gl_PointSize = clamp(26.0 * px * uW.z * (0.5 + 0.7 * aE) / max(d, 0.5), 1.4, 9.0 * px * uW.z);"} }`,
    fragmentShader: rain ? "varying float vA; void main() { gl_FragColor = vec4(vec3(0.62, 0.7, 0.95), vA * 0.34); }" : "uniform vec3 uC; varying float vA; void main() { float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uC, vA * smoothstep(0.5, 0.12, r) * 0.85); }",
  });
  const o = rain ? new THREE.LineSegments(g, m) : new THREE.Points(g, m);
  (o.frustumCulled = false), (o.renderOrder = 6);
  root.add(o);
  return { mesh: o, update: (t, eye) => ((U.t.value = t % 600), U.eye.value.copy(eye)), dispose: () => (o.removeFromParent(), g.dispose(), m.dispose()) };
}

/** The northern lights: curtains hung across the sky, folding slowly. bearing: where their middle hangs (rad; π the north). */
export function createAurora(root, { curtains = 3, bearing = Math.PI } = {}) {
  const g = new THREE.PlaneGeometry(1, 1, 220, 1), T = { value: 0 }, all = [];
  for (let k = 0; k < curtains; k++) {
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, uniforms: { t: T, k: { value: k }, at: { value: bearing } }, name: "Aurora",
      vertexShader: "varying vec2 vUv; uniform float t, k, at; void main() { vUv = uv; float a = (uv.x - 0.5) * 2.5 + at + k * 0.35, r = 1750.0 + 260.0 * sin(uv.x * 9.0 + t * 0.05 + k * 2.0) + 120.0 * sin(uv.x * 23.0 - t * 0.09 + k); vec3 p = vec3(sin(a) * r, 230.0 + k * 90.0 + 60.0 * sin(uv.x * 7.0 + t * 0.04) + uv.y * (640.0 + 160.0 * sin(uv.x * 13.0 + k * 5.0)), cos(a) * r); gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(cameraPosition.x, YBASE, cameraPosition.z), 1.0); }".replace("YBASE", "min(cameraPosition.y, 0.0)"),
      fragmentShader: "varying vec2 vUv; uniform float t, k; float h(float x) { return fract(sin(x * 91.7) * 43758.5); } float n(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); } void main() { float ray = 0.35 + 0.65 * (n(vUv.x * 160.0 + t * 0.35) * 0.55 + n(vUv.x * 420.0 - t * 0.5) * 0.45), band = smoothstep(0.25, 0.8, n(vUv.x * 7.0 + t * 0.06 + k * 11.0)); float y = vUv.y; float a = smoothstep(0.0, 0.07, y) * exp(-y * 3.1) * ray * band * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x); vec3 c = mix(vec3(0.16, 1.0, 0.48), vec3(0.3, 0.42, 1.0), smoothstep(0.1, 0.75, y)); gl_FragColor = vec4(c * a * 1.15, 1.0); }",
    });
    const o = new THREE.Mesh(g, m);
    (o.frustumCulled = false), (o.renderOrder = -1);
    root.add(o), all.push(o);
  }
  return { update: (t) => (T.value = t), dispose: () => (g.dispose(), all.forEach((o) => (o.removeFromParent(), o.material.dispose()))) };
}
