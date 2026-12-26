// The Earth in a sky without air (UNIVERSE.md §4 "The look"): its oceans, its lands, its weather, and the thin blue of its
// air, for every place on the Moon.
//   const e = createEarth({ sun, r, at: [x, y, z] });   root.add(e.mesh);   e.update(t)
import * as THREE from "three";

export function createEarth({ sun, r = 230, at = [900, 640, -1650] } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: sun.clone() }, t: { value: 0 } }, transparent: true, fog: false, name: "Earth",
    vertexShader: "varying vec3 vN, vP, vW; void main() { vN = normalize(mat3(modelMatrix) * normal); vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform vec3 uSun; uniform float t; varying vec3 vN, vP, vW;
        float h(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float n(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
        float f5(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n(p); p = p * 2.07 + 3.1; a *= 0.5; } return s; }
        void main() {
          float a = t * 0.004; vec3 N = normalize(vN), p = normalize(vP), V = normalize(cameraPosition - vW); p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
          float l = f5(p * 2.3 + 11.0), land = smoothstep(0.5, 0.53, l), lat = abs(p.y), cl = f5(p * vec3(3.4, 5.6, 3.4) + f5(p * 4.0 + a * 3.0) * 1.7 + vec3(a, 0.0, 0.0));
          vec3 g = mix(vec3(0.1, 0.24, 0.06), vec3(0.5, 0.38, 0.2), smoothstep(0.52, 0.66, l + 0.18 * (0.35 - abs(lat - 0.35)))), c = mix(mix(vec3(0.012, 0.055, 0.17), vec3(0.03, 0.2, 0.3), smoothstep(0.42, 0.5, l)), g, land);
          c = mix(c, vec3(0.9), smoothstep(0.78, 0.86, lat + 0.1 * (l - 0.5))); c = mix(c, vec3(0.96), smoothstep(0.5, 0.68, cl) * 0.92);
          float d = dot(N, uSun), day = smoothstep(-0.12, 0.35, d), rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          c = c * (0.012 + 2.1 * max(d, 0.0) * day) + vec3(0.7, 0.8, 1.0) * pow(max(dot(N, normalize(V + uSun)), 0.0), 60.0) * (1.0 - land) * 0.5;
          c += vec3(0.16, 0.42, 1.0) * rim * (0.05 + 1.5 * day); gl_FragColor = vec4(c, smoothstep(0.0, 0.05, dot(N, V)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 96, 64), m);
  mesh.position.set(...at), (mesh.rotation.z = 0.41), (mesh.name = "earth"), (mesh.renderOrder = -2);
  return { mesh, update: (t) => (m.uniforms.t.value = t), dispose: () => (mesh.removeFromParent(), mesh.geometry.dispose(), m.dispose()) };
}
