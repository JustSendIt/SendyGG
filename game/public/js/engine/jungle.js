// A forest seen from over the water (UNIVERSE.md §4 "The look"): thousands of crowns packed over a hillside, each a heap of
// leaf clumps in its own green, in cells of their own; whole trees (engine/bigtrees.js, engine/coast.js's palms) stand in
// front of them where you come near.
//   const J = createJungle(root, list, { colors, tier });   list: { x, y, z, s }   J.cull(eye)
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { fbm } from "../meta/nature.js";
import { DICE } from "./land.js";

const shapes = new Map();
/** One crown 1 m across its middle: clumps heaped on clumps, flat under. detail: how finely it's cut. */
function crown(k, detail) {
  const id = `${k}:${detail}`;
  if (shapes.has(id)) return shapes.get(id);
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute("uv"), g.deleteAttribute("normal"), (g = mergeVertices(g, 1e-4));
  const P = g.attributes.position, sh = new Float32Array(P.count), lobes = Array.from({ length: 11 }, (_, i) => { const a = i * 2.4 + k * 1.3, y = 0.95 - (i / 11) * 1.15, r = Math.sqrt(Math.max(0, 1 - y * y)); return [Math.cos(a) * r, y, Math.sin(a) * r, 0.16 + 0.1 * Math.abs(Math.sin(i * 3.1 + k))]; });
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    let q = 0;
    for (const [a, b, c, h] of lobes) q = Math.max(q, h * Math.max(0, 1 - ((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2) / 0.42));
    const r = 0.76 + q + 0.16 * fbm(x * 2.6 + k * 7, y * 2.6, z * 2.6, 3, 3);
    (sh[i] = 0.42 + 0.58 * Math.min(1, q * 4.2) * (0.6 + 0.4 * Math.max(0, y))), P.setXYZ(i, x * r, Math.max(-0.42, y * r * 0.78), z * r);
  }
  g.computeVertexNormals(), g.setAttribute("aSh", new THREE.BufferAttribute(sh, 1));
  shapes.set(id, g);
  return g;
}
export function createJungle(root, list, { colors = ["#2f6a26", "#4a8a30", "#6f9c3a"], tier = 3, cell = 170, near = 230, far = 2600 } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, envMapIntensity: 0.75, name: "Jungle" }), by = new Map(), cells = [], C = colors.map((c) => new THREE.Color(c)), c = new THREE.Color(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aSh; varying float vSh; varying vec3 vJ;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSh = aSh; vJ = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying float vSh; varying vec3 vJ;\n${DICE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      float jp = max(length(dFdx(vJ)), length(dFdy(vJ))), j1 = smoothstep(1.4, 0.35, jp), j2 = smoothstep(0.45, 0.1, jp), ja = n31(vJ * 0.9), jb = n31(vJ * 2.6 + 7.0), jl = 0.5 + (ja - 0.5) * 0.8 * j1 + (jb - 0.5) * 0.7 * j2;
      diffuseColor.rgb *= vSh * (0.42 + 1.16 * jl) * mix(vec3(1.0), vec3(1.24, 1.12, 0.72), smoothstep(0.55, 0.85, jl) * 0.6);`)
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + (viewMatrix * vec4(n31(vJ * 1.3) - 0.5, n31(vJ * 1.3 + 11.0) - 0.3, n31(vJ * 1.3 + 23.0) - 0.5, 0.0)).xyz * (0.5 + 0.7 * j1) + (viewMatrix * vec4(n31(vJ * 3.4 + 5.0) - 0.5, 0.0, n31(vJ * 3.4 + 31.0) - 0.5, 0.0)).xyz * 0.9 * j2);")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= 0.55 + 0.45 * vSh; reflectedLight.indirectSpecular *= 0.3;");
  };
  m.customProgramCacheKey = () => "jungle1";
  list.forEach((o, i) => { const k = `${Math.floor(o.x / cell)},${Math.floor(o.z / cell)},${i % 3}`; (by.get(k) ?? by.set(k, []).get(k)).push(o); });
  for (const [k, l] of by) {
    const v = Number(k.split(",")[2]), make = (d) => {
      const im = new THREE.InstancedMesh(crown(v, d), m, l.length);
      l.forEach((o, i) => { const h = Math.abs(Math.sin(o.x * 12.99 + o.z * 78.23)) * 43758.5 % 1, h2 = Math.abs(Math.sin(o.x * 39.3 + o.z * 11.1)) * 24634.6 % 1; im.setMatrixAt(i, M.compose(p.set(o.x, o.y + o.s * 0.4, o.z), q.setFromAxisAngle(UP, h * 6.28), s.set(o.s * (0.85 + 0.3 * h2), o.s * (0.8 + 0.5 * h), o.s * (0.85 + 0.3 * h)))), im.setColorAt(i, c.copy(C[Math.floor(h * 2.999)]).lerp(C[Math.floor(h2 * 2.999)], 0.4).multiplyScalar(0.8 + 0.4 * h2)); });
      (im.matrixAutoUpdate = false), (im.receiveShadow = true), (im.name = "jungle"), im.computeBoundingSphere();
      return root.add(im), im;
    };
    cells.push(tier >= 3 ? [make(4), make(2), make(1)] : tier === 2 ? [make(2), make(1)] : [make(1)]);
  }
  const at = tier >= 3 ? [near * 0.6, near * 2.2] : [near * 1.4]; // (how near each cut of it takes over)
  return { cull(eye) { for (const L of cells) { const b = L[0].boundingSphere, d = b.center.distanceTo(eye) - b.radius; let k = at.findIndex((x) => d < x); if (k < 0 || k >= L.length) k = L.length - 1; L.forEach((o, i) => (o.visible = i === k && d < far)); } } };
}
