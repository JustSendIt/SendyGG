// The synthwave night: a sky dome (violet zenith, magenta-to-cyan horizon,
// twinkling stars, a striped sunset sun in the north), a ring of wireframe
// mountains on the horizon, and the glowing grid sea far below the islands.
// All shaders; nothing here allocates per frame (the time is one uniform).
import * as THREE from "three";

// just over the horizon, a little west of north: from the Launchpad it sets between the ID Office and the Power Tower
export const SUN_DIR = new THREE.Vector3(-Math.sin(0.42), 0.075, -Math.cos(0.42)).normalize();
export const SEA_Y = -26;

const skyVert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // on the far plane
  }`;
const skyFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSun;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    // the gradient: night violet overhead, a deep purple band, a hot magenta horizon, cyan under it
    vec3 zen = vec3(0.006, 0.004, 0.03);
    vec3 mid = vec3(0.07, 0.015, 0.16);
    vec3 hor = vec3(0.62, 0.06, 0.4);
    vec3 low = vec3(0.02, 0.35, 0.55);
    vec3 col = mix(mid, zen, smoothstep(0.05, 0.6, y));
    float sunSide = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0);
    col = mix(col, hor * (0.4 + 0.6 * pow(sunSide, 3.0)), smoothstep(0.26, 0.0, y) * smoothstep(-0.06, 0.02, y));
    col = mix(col, low * 0.6, smoothstep(0.0, -0.08, y));
    // stars: a hashed grid on the dome, twinkling
    vec2 sp = vec2(atan(d.z, d.x) * 120.0, asin(clamp(y, -1.0, 1.0)) * 120.0);
    vec2 cell = floor(sp);
    float h = hash(cell);
    vec2 f = fract(sp) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6;
    float star = step(0.985, h) * smoothstep(0.09, 0.0, length(f)) * smoothstep(0.08, 0.35, y);
    star *= 0.6 + 0.4 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
    col += vec3(0.85, 0.9, 1.0) * star * 2.2;
    // the sun: a disc in the north, gold to magenta top to bottom, cut by stripes that widen downward
    float sd = acos(clamp(dot(d, uSun), -1.0, 1.0));
    float r = 0.21;
    if (sd < r) {
      float v = (d.y - uSun.y) / r; // -1 bottom .. 1 top
      vec3 sc = mix(vec3(1.25, 0.08, 0.62), vec3(1.45, 0.95, 0.12), smoothstep(-0.9, 0.85, v));
      float band = fract(v * 5.0 + uTime * 0.05);
      float gap = smoothstep(0.15, -0.85, v) * 0.55;
      float cut = v < 0.15 ? step(band, gap) : 0.0;
      float edge = smoothstep(r, r - 0.006, sd);
      col = mix(col, sc, edge * (1.0 - cut));
    }
    // the sun's glow on the haze
    col += vec3(1.0, 0.25, 0.6) * 0.16 * exp(-sd * 5.0) * smoothstep(-0.05, 0.1, y);
    gl_FragColor = vec4(col, 1.0);
  }`;

const seaVert = /* glsl */ `
  varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const seaFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCam;
  uniform vec3 uFog;
  varying vec3 vW;
  float line(float x, float w) {
    float fx = abs(fract(x) - 0.5);
    float aa = fwidth(x);
    return 1.0 - smoothstep(w - aa, w + aa, 0.5 - fx);
  }
  void main() {
    vec2 p = vW.xz / 12.0;
    p.y += uTime * 0.06;
    float g = max(line(p.x, 0.035), line(p.y, 0.035));
    float g2 = max(line(p.x * 4.0, 0.03), line(p.y * 4.0, 0.03)) * 0.25;
    float dist = length(vW.xz - uCam.xz);
    float fade = exp(-dist * 0.0024);
    vec3 base = vec3(0.02, 0.006, 0.05);
    vec3 lineCol = mix(vec3(0.0, 0.9, 1.0), vec3(1.0, 0.17, 0.84), 0.5 + 0.5 * sin(vW.x * 0.004 + uTime * 0.15));
    vec3 col = base + lineCol * (g * 2.6 + g2 * 1.2) * fade;
    // the horizon swallows it
    float far = smoothstep(250.0, 1300.0, dist);
    col = mix(col, uFog, far);
    gl_FragColor = vec4(col, 1.0);
  }`;

/** Adds the sky, the mountains and the sea to `scene`; returns { update(t, camera) }. */
export function buildSky(scene, { fogColor }) {
  const uniforms = { uTime: { value: 0 }, uSun: { value: SUN_DIR.clone() } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1000, 48, 24),
    new THREE.ShaderMaterial({ uniforms, vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false }),
  );
  sky.name = "sky";
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // the sea: a big plane that follows the camera in whole grid cells (so the lines never swim)
  const seaU = { uTime: uniforms.uTime, uCam: { value: new THREE.Vector3() }, uFog: { value: new THREE.Color(fogColor) } };
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: seaU, vertexShader: seaVert, fragmentShader: seaFrag, fog: false }));
  sea.position.y = SEA_Y;
  sea.name = "sea";
  sea.frustumCulled = false;
  scene.add(sea);

  // the mountain ring: jagged ridges round the horizon, dark faces with a neon crest
  const mountains = buildMountains();
  scene.add(mountains);

  return {
    sky,
    sea,
    mountains,
    update(t, camera) {
      uniforms.uTime.value = t;
      sky.position.copy(camera.position);
      seaU.uCam.value.copy(camera.position);
      sea.position.x = Math.round(camera.position.x / 48) * 48;
      sea.position.z = Math.round(camera.position.z / 48) * 48;
      mountains.position.x = camera.position.x;
      mountains.position.z = camera.position.z;
    },
  };
}

function buildMountains() {
  const g = new THREE.Group();
  g.name = "mountains";
  const N = 180, R = 820;
  const pos = [], col = [], crest = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const hs = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const base = 46 + 70 * Math.abs(Math.sin(a * 3.1 + 0.6)) * (0.6 + 0.4 * Math.sin(a * 7.3));
    // lower straight ahead in the north (sin a = -1), so the sun clears them
    const dip = 1 - 0.62 * Math.pow(Math.max(0, -Math.sin(a)), 4);
    hs.push(Math.max(14, base * (0.55 + 0.6 * rnd()) * dip));
  }
  const yb = -40;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const p0 = [Math.cos(a0) * R, yb, Math.sin(a0) * R];
    const p1 = [Math.cos(a1) * R, yb, Math.sin(a1) * R];
    const pk = [Math.cos(am) * (R - 30), hs[i], Math.sin(am) * (R - 30)];
    pos.push(...p0, ...pk, ...p1);
    const dark = [0.035, 0.01, 0.07], lit = [0.12, 0.03, 0.2];
    col.push(...dark, ...lit, ...dark);
    crest.push(...p0, ...pk, ...pk, ...p1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const faces = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  faces.frustumCulled = false;
  g.add(faces);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(crest, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: new THREE.Color("#ff2bd6").multiplyScalar(2.2), fog: false }));
  lines.name = "Neon_ridge";
  lines.frustumCulled = false;
  g.add(lines);
  return g;
}
