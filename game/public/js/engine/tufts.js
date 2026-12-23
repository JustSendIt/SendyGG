// Grass that stands up (UNIVERSE.md §4 "The look"): tufts of thin blades, each with its own height, lean and droop, bent
// by the same wind as the trees. Send Golf grows them round your ball; Send Racing along its verges.
//   tuft(n, { seg, wide })       one tuft's geometry (its color's red runs 0 at the root to 1 at the tip)
//   tuftMaterial(shared)         its material: aRoot and aTip an instance (colors), the wind's uniforms (meta/wind.js)
//   createTufts(root, list, o)   thousands of them in cells; .cull(eye) draws the near ones only
import * as THREE from "three";
import { WIND_GLSL } from "../meta/wind.js";

export function tuft(n, { seg: SEG = 3, wide = 1 } = {}) {
  const pos = [], nor = [], col = [], idx = [];
  let s = 97;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < n; b++) {
    const a = r() * 6.283, off = 0.21 * Math.sqrt(r()), H = 0.2 + 0.32 * r(), W = (0.009 + 0.008 * r()) * wide, lean = 0.12 + 0.4 * r(), curl = 1 + 2.4 * r(), f = a + (r() - 0.5) * 1.6, base = pos.length / 3;
    let x = Math.cos(a) * off, y = 0, z = Math.sin(a) * off;
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG, th = lean + curl * H * u, w = W * (1 - u ** 1.8);
      if (i) (x += Math.cos(a) * Math.sin(th) * (H / SEG)), (y += Math.cos(th) * (H / SEG)), (z += Math.sin(a) * Math.sin(th) * (H / SEG));
      for (const k of i < SEG ? [-1, 1] : [0]) pos.push(x - Math.sin(f) * w * k, y, z + Math.cos(f) * w * k), nor.push(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35), col.push(u ** 0.8, 0, 0);
      if (i < SEG - 1) idx.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3);
      else if (i === SEG - 1) idx.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v] of [["position", pos], ["normal", nor], ["color", col]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  return g;
}

export function tuftMaterial(shared) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${WIND_GLSL}\nattribute vec3 aRoot; attribute vec3 aTip;`)
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = mix(aRoot, aTip, color.r);")
      .replace(
        "#include <project_vertex>",
        `vec4 wp = instanceMatrix * vec4(transformed, 1.0);
vec2 w = windAt(wp.xz);
float up = max(0.0, transformed.y);
wp.xz += w * up * up * 0.7;
wp.y -= dot(w, w) * up * up * 0.15;
vec4 mvPosition = viewMatrix * modelMatrix * wp;
gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  m.customProgramCacheKey = () => "golfGrass2";
  return m;
}

/** list: [{ x, y, z, s, sy, ry, root, tip }] (colors: THREE.Color or CSS). */
export function createTufts(root, list, { shared, blades = 12, cell = 36, far = 70 } = {}) {
  const base = tuft(blades), mat = tuftMaterial(shared), by = new Map(), out = [], M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  for (const o of list) {
    const k = `${Math.floor(o.x / cell)},${Math.floor(o.z / cell)}`;
    (by.get(k) ?? by.set(k, []).get(k)).push(o);
  }
  for (const l of by.values()) {
    const g = new THREE.BufferGeometry();
    for (const k of ["position", "normal", "color"]) g.setAttribute(k, base.attributes[k]);
    g.setIndex(base.index);
    const a = new Float32Array(l.length * 3), b = new Float32Array(l.length * 3), m = new THREE.InstancedMesh(g, mat, l.length);
    l.forEach((o, i) => {
      M.compose(p.set(o.x, o.y, o.z), q.setFromAxisAngle(up, o.ry ?? 0), s.set(o.s, o.sy ?? o.s, o.s));
      m.setMatrixAt(i, M);
      c.set(o.root).toArray(a, i * 3), c.set(o.tip).toArray(b, i * 3);
    });
    g.setAttribute("aRoot", new THREE.InstancedBufferAttribute(a, 3)), g.setAttribute("aTip", new THREE.InstancedBufferAttribute(b, 3));
    m.computeBoundingSphere();
    (m.receiveShadow = true), (m.matrixAutoUpdate = false), (m.name = "tufts");
    root.add(m), out.push(m);
  }
  return { meshes: out, cull(eye) { for (const m of out) m.visible = m.boundingSphere.center.distanceTo(eye) - m.boundingSphere.radius < far; } };
}
