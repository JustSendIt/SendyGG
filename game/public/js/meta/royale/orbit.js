// The world from up there: what's outside Send Royale's ship (setting.js runs it). From the rocket's height the sky goes
// black and full of stars, the sea bends away into the curve of the world (land-water.js reads meta.landSky.bend) with
// the air's thin blue line along its edge, and weather drifts far out over the sea: never over the island, which stays
// clear from one end of the ride to the other. All of it fades back into the day as you fall.
//
//   createOrbit({ meta, scene, map, light, haze, low }) → { k, update(camera, up, dt), dispose() }     k: 0 the day … 1 space
//   bendAt(d)       how far the sea has sunk `d` m from the island's middle, at full bend
//   edgeAt(up, d)   how far under level the world's edge lies (radians), seen from `up` m over the sea and `d` m from the middle
import * as THREE from "three";
import { smooth } from "../../helpers.js";

export const BEND = { from: 1900, r: 8200 }; // m from the island's middle the sea starts to fall away; the curve's radius
export const bendAt = (d) => { const s = Math.max(0, d - BEND.from); return (s * s) / (2 * BEND.r); };
export function edgeAt(up, d = 0) {
  const s0 = BEND.from + d, s = -s0 + Math.sqrt(s0 * s0 + 2 * BEND.r * up); // (where a line from the eye just touches the curve)
  return Math.atan(s / BEND.r);
}

const NOISE = /* glsl */ `
float h3(vec3 p) { p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < OCT; i++) { s += a * n2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }`;
const SPACE = /* glsl */ `
uniform float uK, uUp, uFrom, uR; uniform vec2 uC; uniform vec3 uSun, uMoon, uAir; varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float l = max(length(d.xz), 1e-4), m = -d.y / l; vec2 u = d.xz / l;
  // how near this line of sight comes to the sea, m: it runs level as far as the bend, then along a curve that falls away
  float b = dot(uC, u), s0 = max(0.0, -b + sqrt(max(0.0, b * b - dot(uC, uC) + uFrom * uFrom)));
  float g = m > 0.0 ? uUp - m * s0 - m * m * uR * 0.5 : uUp - m * 2600.0;
  float mu = dot(d, uSun), day = 0.55 + 0.45 * smoothstep(-0.6, 0.5, dot(u, normalize(uSun.xz + 1e-4)));
  vec3 c = vec3(0.004, 0.006, 0.013) + vec3(0.012, 0.016, 0.034) * smoothstep(0.35, 0.8, fbm(vec2(atan(d.z, d.x) * 2.2, d.y * 3.0) + 4.0)) * (1.0 - smoothstep(0.0, 0.7, abs(d.y - 0.35 * sin(atan(d.z, d.x) + 0.7))));
  for (int k = 0; k < 2; k++) { // stars: many small, a few bright
    vec3 q = d * (k == 0 ? 95.0 : 38.0), i = floor(q), f = fract(q) - 0.5; float r = h3(i + float(k) * 17.0), w = max(0.1, 1.1 * length(fwidth(q)));
    vec3 o = 0.5 * (vec3(h3(i + 3.1), h3(i + 5.7), h3(i + 9.2)) - 0.5);
    c += step(k == 0 ? 0.93 : 0.95, r) * smoothstep(w, w * 0.25, length(f - o)) * (k == 0 ? 0.55 : 1.8) * (0.35 + h3(i + 1.3)) * mix(vec3(1.0, 0.86, 0.7), vec3(0.74, 0.86, 1.0), h3(i + 7.7)) * smoothstep(60.0, 520.0, g);
  }
  float mm = dot(d, uMoon); // the Moon, lit from where the sun is
  if (mm > 0.9984) {
    vec3 X = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), Y = cross(X, uMoon); vec2 p = vec2(dot(d, X), dot(d, Y)) / 0.0524; float rr = dot(p, p);
    if (rr < 1.0) {
      vec3 N = normalize(p.x * X + p.y * Y - sqrt(1.0 - rr) * uMoon); float sea = fbm(p * 2.1 + 3.0), pit = fbm(p * 7.0 + 11.0);
      c = mix(c, vec3(0.86, 0.85, 0.82) * (0.62 + 0.5 * smoothstep(0.42, 0.6, sea) + 0.3 * (pit - 0.5)) * max(0.02, dot(N, uSun)) * 1.5, smoothstep(1.0, 0.97, rr));
    }
  }
  // the air along the world's edge: a white-blue line, a deeper blue over it
  c += uAir * day * (1.15 * exp(-max(g, 0.0) / 75.0) + 0.5 * exp(-max(g, 0.0) / 260.0)) + vec3(0.03, 0.1, 0.34) * day * exp(-max(g, 0.0) / 340.0);
  c += vec3(1.0, 0.95, 0.86) * (0.22 * pow(max(mu, 0.0), 40.0) + 1.4 * pow(max(mu, 0.0), 900.0)) + vec3(30.0, 27.0, 22.0) * smoothstep(0.99985, 0.99992, mu);
  gl_FragColor = vec4(c, uK);
}`;
const WEATHER = /* glsl */ `
uniform float uK, uT; uniform vec3 uSun, uLit, uAir; uniform vec2 uMid; varying vec3 vW;
${NOISE}
float cover(vec2 p) { vec2 w = vec2(fbm(p * 0.7 + 3.0), fbm(p * 0.7 + 9.0)); return fbm(p + 1.6 * w); }
void main() {
  float r = length(vW.xz - uMid), away = length(vW - cameraPosition);
  vec2 p = vW.xz * 0.00062 + uT * vec2(0.0011, 0.0006); float n = cover(p), a = smoothstep(0.45, 0.7, n) * smoothstep(2350.0, 3300.0, r);
  if (a < 0.004) discard;
  float lit = clamp(0.5 + (n - cover(p + normalize(uSun.xz + 1e-4) * 0.09)) * 3.6, 0.0, 1.0);
  vec3 c = mix(vec3(0.42, 0.5, 0.62), uLit, 0.35 + 0.65 * lit);
  gl_FragColor = vec4(mix(c, uAir, 0.75 * smoothstep(3400.0, 9000.0, away)), a * 0.9 * uK);
}`;

export function createOrbit({ meta, scene, map, light, haze, low = false }) {
  const sun = light.dir.clone().normalize(), flat = Math.hypot(sun.x, sun.z) || 1, [cx, cz] = map.center, mid = new THREE.Vector2(cx, cz), defines = { OCT: low ? 3 : 5 };
  const air = new THREE.Color("#a9d4ff").lerp(haze, 0.25);
  // the Moon: across the sky from the sun, a little over the world's edge
  const moon = new THREE.Vector3((-sun.x / flat) * 0.9 + (sun.z / flat) * 0.5, 0.16, (-sun.z / flat) * 0.9 - (sun.x / flat) * 0.5).normalize();
  const U = { uK: { value: 0 }, uUp: { value: 1500 }, uFrom: { value: BEND.from }, uR: { value: BEND.r }, uC: { value: new THREE.Vector2() }, uSun: { value: sun }, uMoon: { value: moon }, uAir: { value: air } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({ name: "royale-space", defines, uniforms: U, side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false, vertexShader: "varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }", fragmentShader: SPACE }));
  dome.scale.setScalar(34000);
  dome.renderOrder = -5; // (behind everything see-through: the sea, the glass)
  // the weather: one sheet round the island, bent as the sea is
  const rings = low ? 18 : 34, segs = low ? 64 : 128, P = [], I = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= segs; j++) { const r = 2300 + 7200 * (i / rings) ** 1.3, a = (j / segs) * Math.PI * 2; P.push(cx + Math.cos(a) * r, map.SEA_Y + 110 - bendAt(r), cz + Math.sin(a) * r); }
  for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) { const a = i * (segs + 1) + j, b = a + segs + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const sheet = new THREE.BufferGeometry();
  sheet.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), sheet.setIndex(I);
  const V = { uK: U.uK, uT: { value: 0 }, uSun: U.uSun, uLit: { value: new THREE.Color("#ffffff").lerp(new THREE.Color(light.mood.sun[2]), 0.35).multiplyScalar(0.98) }, uAir: U.uAir, uMid: { value: mid } };
  const weather = new THREE.Mesh(sheet, new THREE.ShaderMaterial({ name: "royale-weather", defines, uniforms: V, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, vertexShader: "varying vec3 vW; void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }", fragmentShader: WEATHER }));
  weather.renderOrder = 2; // (over the sea, under the glass)
  for (const m of [dome, weather]) (m.frustumCulled = false), (m.visible = false), scene.add(m);
  const bend = (meta.landSky.bend = { x: cx, z: cz, from: BEND.from, k: 0 });
  const O = {
    k: 0,
    air,
    update(camera, up, dt = 0) {
      const k = (O.k = smooth(700, 1300, up)), p = camera.position;
      dome.visible = weather.visible = k > 0.004;
      bend.k = k / (2 * BEND.r);
      if (!dome.visible) return;
      dome.position.copy(p);
      U.uK.value = k, U.uUp.value = Math.max(1, p.y - map.SEA_Y), U.uC.value.set(p.x - cx, p.z - cz), U.uR.value = BEND.r / Math.max(k, 0.02);
      V.uT.value = (V.uT.value + dt) % 6000;
    },
    dispose() {
      meta.landSky && (meta.landSky.bend = null);
      for (const m of [dome, weather]) scene.remove(m), m.geometry.dispose(), m.material.dispose();
    },
  };
  return O;
}
