// Send Sports' balls, each with its real surface (UNIVERSE.md §4 "Send Sports"), worked out in the shader from where on
// the ball it is, so it's sharp from any distance: a soccer ball's 32 stitched panels, a basketball's pebbles and
// channels, a tennis ball's felt and seam, a baseball's red stitches, a volleyball's panels, a football's leather,
// stripes and laces, a puck's knurled edge, a bowling ball's swirl. In Send's greens and white.
//   ballMesh(sport, map) → a mesh (its radius the rules' own)      rollBall(mesh, velocity, r, dt, onGround): it turns as it goes
//   createGlide() → glide(at, way, dt): from the field to somebody's hands and back, it's never in one place and then in another
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const RADIUS = { football: 0.085, soccer: 0.11, hoops: 0.12, tennis: 0.034, volley: 0.105, hockey: 0.038, slugger: 0.037, bowling: 0.108, putt: 0.03 };
const PHI = (1 + Math.sqrt(5)) / 2;
/** A football's faces (unit normals): 12 pentagons and 20 hexagons, each with how far its plane is from the middle. */
export function soccerFaces() {
  const pent = [], hex = [], n = (v) => new THREE.Vector3(...v).normalize();
  for (const a of [-1, 1]) for (const b of [-PHI, PHI]) pent.push(n([0, a, b]), n([a, b, 0]), n([b, 0, a]));
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) hex.push(n([x, y, z]));
  for (const a of [-1 / PHI, 1 / PHI]) for (const b of [-PHI, PHI]) hex.push(n([0, a, b]), n([a, b, 0]), n([b, 0, a]));
  return { pent, hex, dp: 0.9393, dh: 0.9149 };
}
const vec = (v) => `vec3(${v.toArray().map((x) => x.toFixed(6)).join(",")})`;
const SURFACE = {
  soccer() {
    const F = soccerFaces(), all = [...F.pent.map((v) => [v, F.dp]), ...F.hex.map((v) => [v, F.dh])];
    return `vec3 f[32]; float a = -9.0, b = -9.0; int id = 0;
      ${all.map(([v, d], i) => `f[${i}] = ${vec(v.clone().divideScalar(d))};`).join("")}
      for (int i = 0; i < 32; i++) { float k = dot(n, f[i]); if (k > a) { b = a; a = k; id = i; } else if (k > b) b = k; }
      float seam = a - b, pentagon = id < 12 ? 1.0 : 0.0, ring = id < 12 ? a : 0.0;
      c = mix(vec3(0.93, 0.95, 0.92), vec3(0.012, 0.03, 0.014), pentagon);
      c = mix(c, vec3(0.33, 0.8, 0.012), pentagon * (smoothstep(1.028, 1.032, ring) - smoothstep(1.043, 1.047, ring)));
      c *= 1.0 - 0.55 * smoothstep(0.012, 0.002, seam);
      h = smoothstep(0.0, 0.035, seam) * 0.0022 + 0.00016 * vnoise(n * 90.0); rough = 0.34;`;
  },
  hoops: () => `float s = min(abs(n.y), abs(n.x)); s = min(s, abs(abs(n.x) - 0.70 + 0.24 * n.y * n.y) * 0.9);
      float line = smoothstep(0.034, 0.024, s);
      c = mix(vec3(0.62, 0.19, 0.035) * (0.86 + 0.2 * vnoise(n * 7.0)), vec3(0.012), line);
      vec3 g = fract(n * 46.0) - 0.5; float peb = smoothstep(0.42, 0.1, length(g));
      h = -0.0022 * line + 0.0006 * peb * (1.0 - line) * near; rough = 0.62;`,
  tennis: () => `float s = abs(n.z - 1.55 * (n.x * n.x - n.y * n.y)) / 1.9; float line = smoothstep(0.052, 0.036, s);
      c = mix(vec3(0.62, 0.86, 0.05) * (0.8 + 0.35 * vnoise(n * 40.0)), vec3(0.9), line);
      h = -0.0009 * line + 0.0006 * vnoise(n * 120.0); rough = 0.98;`,
  slugger: () => `float f = n.z - 1.55 * (n.x * n.x - n.y * n.y), s = abs(f) / 1.9, a = atan(n.y, n.x);
      float st = smoothstep(0.1, 0.085, s) * smoothstep(0.01, 0.02, s) * smoothstep(0.24, 0.36, abs(fract(a * 14.0 + sign(f) * s * 5.0) - 0.5));
      c = mix(vec3(0.91, 0.9, 0.85) * (0.92 + 0.1 * vnoise(n * 14.0)), vec3(0.62, 0.02, 0.02), st);
      c *= 1.0 - 0.4 * smoothstep(0.012, 0.004, s);
      h = 0.0009 * st - 0.0006 * smoothstep(0.014, 0.004, s) + 0.00012 * vnoise(n * 70.0); rough = 0.55;`,
  volley: () => `vec3 m = abs(n); vec2 q; float face;
      if (m.x > m.y && m.x > m.z) (q = n.yz / m.x, face = 0.0); else if (m.y > m.z) (q = n.zx / m.y, face = 1.0); else (q = n.xy / m.z, face = 2.0);
      float t = q.x * 1.5 + 1.5, strip = floor(clamp(t, 0.0, 2.999)), g = min(min(fract(t), 1.0 - fract(t)) / 1.5, 1.0 - max(abs(q.x), abs(q.y)));
      c = strip == 1.0 ? vec3(0.93, 0.95, 0.92) : mod(face, 3.0) == 0.0 ? vec3(0.02, 0.2, 0.045) : mod(face, 3.0) == 1.0 ? vec3(0.4, 0.82, 0.02) : vec3(0.93, 0.95, 0.92);
      c *= 1.0 - 0.5 * smoothstep(0.035, 0.008, g);
      h = 0.0016 * smoothstep(0.0, 0.09, g) + 0.0001 * vnoise(n * 90.0); rough = 0.5;`,
  football: () => `float s = abs(abs(vB.z) - 0.105);
      float line = smoothstep(0.012, 0.009, s), seam = smoothstep(0.0022, 0.0008, min(abs(vB.x), abs(vB.y)));
      c = mix(vec3(0.24, 0.07, 0.022) * (0.8 + 0.35 * vnoise(vB * 60.0)), vec3(0.9), line);
      c = mix(c, vec3(0.05, 0.012, 0.004), seam);
      vec3 g = fract(vB * 420.0) - 0.5; h = 0.0005 * smoothstep(0.42, 0.1, length(g)) * near - 0.0012 * seam; rough = 0.6;`,
  hockey: () => `c = vec3(0.012); float side = smoothstep(0.7, 0.4, abs(normalize(vB * vec3(1.0, 3.0, 1.0)).y)), a = atan(vB.z, vB.x);
      h = 0.0006 * side * sin(a * 60.0 + vB.y * 900.0) * sin(a * 60.0 - vB.y * 900.0); rough = 0.55;`,
};
function surface(sport) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, clearcoat: sport === "soccer" ? 0.5 : sport === "volley" ? 0.25 : 0, clearcoatRoughness: 0.3 });
  m.name = `Ball_${sport}`;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vB;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvB = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vB; float bH = 0.0, bRough = 0.5;
      float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float vnoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void ballAt(out vec3 c, out float h, out float rough) { vec3 n = normalize(vB); float near = smoothstep(0.012, 0.003, fwidth(n.x) + fwidth(n.y)); c = vec3(1.0); h = 0.0; rough = 0.5; ${SURFACE[sport]()} }`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nvec3 bC; ballAt(bC, bH, bRough); diffuseColor.rgb = bC;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = bRough;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      { vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1);
        normal = normalize(abs(det) * normal - sign(det) * (dFdx(bH) * r1 + dFdy(bH) * r2) * -1.0); }`);
  };
  m.customProgramCacheKey = () => `ball1-${sport}`;
  return m;
}
export function ballMesh(sport, map = null) {
  const r = RADIUS[sport] ?? 0.11;
  let geo, mat;
  if (sport === "bowling") (geo = new THREE.SphereGeometry(r, 48, 32)), (mat = new THREE.MeshPhysicalMaterial({ map, color: "#0e7a34", roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }));
  else if (sport === "putt") (geo = new THREE.SphereGeometry(r, 24, 16)), (mat = new THREE.MeshPhysicalMaterial({ color: "#f6f9f4", roughness: 0.3, clearcoat: 0.8 }));
  else if (sport === "hockey") {
    geo = new THREE.LatheGeometry([[0, -0.0127], [0.0345, -0.0127], [0.0375, -0.0105], [0.0381, -0.006], [0.0381, 0.006], [0.0375, 0.0105], [0.0345, 0.0127], [0, 0.0127]].map(([x, y]) => new THREE.Vector2(x, y)), 48);
    mat = surface(sport);
  } else if (sport === "football") {
    // a prolate spheroid, 11 inches by 6.7, its points drawn in; its laces raised along the top
    const prof = [...Array(33).keys()].map((i) => { const u = i / 32, a = u * Math.PI; return new THREE.Vector2(r * Math.pow(Math.sin(a), 1.22), -0.142 * Math.cos(a)); });
    const lace = [new THREE.CapsuleGeometry(0.0032, 0.105, 4, 8).rotateX(Math.PI / 2).translate(0, r + 0.002, 0), ...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => new THREE.CapsuleGeometry(0.0028, 0.022, 4, 8).rotateZ(Math.PI / 2).translate(0, r + 0.0032 - 0.00018 * k * k, k * 0.012))];
    geo = new THREE.LatheGeometry(prof, 40).rotateX(Math.PI / 2);
    mat = surface(sport);
    const m = new THREE.Mesh(geo, mat), l = new THREE.Mesh(mergeGeometries(lace), new THREE.MeshStandardMaterial({ color: "#f7faf4", roughness: 0.6 }));
    m.add(l);
    m.castShadow = l.castShadow = true;
    return m;
  } else (geo = new THREE.SphereGeometry(r, 48, 32)), (mat = surface(sport));
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}
const AX = new THREE.Vector3(), DQ = new THREE.Quaternion();
const GLIDE = { s: 0.045, reach: 1.2, far: 6, fast: 60 }; // s: two thirds of the way in that, up to a reach (m); a longer way takes longer (a football's snap flies back); m: further than that it has been put somewhere else (a restart), and so it has at m/s
/**
 * Where a ball is drawn has more than one say: the field's (between two of the server's pictures), a dribble's, the hands
 * it's in, your own hand's in VR. As one takes over from another it glides across in about a tenth of a second instead of
 * being elsewhere from one picture to the next.
 *   at   where it is by whoever has the say now (a Vector3, changed in place)      way   who that is (any number)
 */
export function createGlide() {
  const was = new THREE.Vector3(), raw = new THREE.Vector3(), v = new THREE.Vector3(), off = new THREE.Vector3();
  let by = null, s = GLIDE.s;
  return (at, way, dt) => {
    if (!(dt > 0)) return at.add(off);
    if (by !== null && way !== by) {
      off.copy(was).addScaledVector(v, dt).sub(at); // (from where it would be by now)
      if (off.lengthSq() > GLIDE.far ** 2) off.set(0, 0, 0);
      s = GLIDE.s * Math.max(1, off.length() / GLIDE.reach);
    } else if (by !== null) v.copy(at).sub(raw).divideScalar(dt);
    if (v.lengthSq() > GLIDE.fast ** 2) v.set(0, 0, 0);
    (by = way), raw.copy(at), off.multiplyScalar(Math.exp(-dt / s));
    return was.copy(at.add(off)), at;
  };
}
/** Turns a ball as it goes: rolling (its way over its radius) on the ground, the same spin carried on through the air. */
export function rollBall(mesh, v, r, dt, onGround) {
  const S = (mesh.userData.spin ??= new THREE.Vector3()), k = 1 - Math.exp(-dt * (onGround ? 18 : 0.4));
  AX.set(v?.z ?? 0, 0, -(v?.x ?? 0)).divideScalar(r); // (about the axis square to its way: up × v)
  S.lerp(AX, k);
  const w = Math.min(60, S.length());
  if (w < 1e-3) return;
  mesh.quaternion.premultiply(DQ.setFromAxisAngle(AX.copy(S).normalize(), w * dt));
}
