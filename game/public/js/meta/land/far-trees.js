// The far forest: every tree past the near chunks as one card that turns to face you, wearing a picture of the real tree
// (trees.js's own, taken once at the start) and lit as a round crown. Two triangles a tree, one draw for all of them.
//   const F = createFarTrees({ renderer, group, trees, uMask, chunk, chunks })
//   F.add(key, [{ k: "tree:oak", x, y, z, s }]), F.remove(key), F.pool
import * as THREE from "three";
import { createPool } from "./pool.js";
import { SPECIES, speciesGeometry } from "../trees.js";

const KINDS = ["oak", "birch", "pine", "apple", "maple", "cherry", "shrub", "azalea"], PX = 256, AS = { bogtree: "birch", hideout: "shrub", boxwood: "shrub" };
const h01 = (x, z, k) => { let h = (Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(z * 10) | 0, 19349663) ^ Math.imul(k, 83492791)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };

/** The trees' pictures, one to a cell: { target, size: kind → meters across its cell }. */
function portraits(renderer, trees) {
  const target = new THREE.WebGLRenderTarget(PX * 4, PX * 2, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, 0, 1, 200), size = {}, was = { t: renderer.getRenderTarget(), c: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha(), auto: renderer.autoClear, sh: renderer.shadowMap.autoUpdate };
  scene.add(new THREE.HemisphereLight("#ffffff", "#7d8288", Math.PI));
  function paint() {
  trees.sun(new THREE.Vector3(0, 1, 0), new THREE.Color(0, 0, 0), 0);
  const { mat } = trees.materials(0);
  (renderer.shadowMap.autoUpdate = false), (renderer.autoClear = false), renderer.setRenderTarget(target), renderer.setClearColor(0x000000, 0), renderer.clear();
  KINDS.forEach((k, i) => {
    const src = speciesGeometry(k)[1], g = new THREE.BufferGeometry();
    (g.index = src.index), Object.entries(src.attributes).forEach(([n, a]) => g.setAttribute(n, a));
    for (const [n, a] of [["aTint", [1, 1, 1]], ["aShake", [0, 0, 0, -99]], ["aVar", [0, 0, 0, 0.5]]]) g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(a), a.length));
    const mesh = new THREE.InstancedMesh(g, mat, 1);
    mesh.setMatrixAt(0, new THREE.Matrix4()), (mesh.frustumCulled = false), src.computeBoundingBox();
    const b = src.boundingBox, R = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z), S = (size[k] = Math.max(2 * R, b.max.y) * 1.06);
    (cam.left = -S / 2), (cam.right = S / 2), (cam.top = S), (cam.bottom = 0), cam.position.set(0, 0, 100), cam.updateProjectionMatrix();
    target.viewport.set((i % 4) * PX, Math.floor(i / 4) * PX, PX, PX), renderer.setRenderTarget(target);
    scene.add(mesh), renderer.render(scene, cam), scene.remove(mesh), mesh.dispose();
  });
  target.viewport.set(0, 0, PX * 4, PX * 2);
  renderer.setRenderTarget(was.t), renderer.setClearColor(was.c, was.a), (renderer.autoClear = was.auto), (renderer.shadowMap.autoUpdate = was.sh);
  }
  paint();
  renderer.domElement.addEventListener("webglcontextrestored", paint); // (new graphics, as when a headset's on another chip: their pictures are taken again)
  return { target, size };
}

export function createFarTrees({ renderer, group, trees, uMask, chunk, chunks }) {
  const { target, size } = portraits(renderer, trees), m4 = new THREE.Matrix4(), c4 = new THREE.Color(), SNOW = new THREE.Color(1.5, 1.62, 1.8);
  const mat = new THREE.MeshLambertMaterial({ name: "FarTrees" });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTrees: { value: target.texture }, uMask });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D uMask; attribute float aCell; varying vec2 vC; varying float vLow; vec3 fR, fU, fD, fN;`)
      .replace("#include <beginnormal_vertex>", `
        vec3 fP = instanceMatrix[3].xyz; fD = normalize(cameraPosition - fP); fR = normalize(vec3(fD.z, 0.0, -fD.x) + vec3(1e-5, 0.0, 0.0)); fU = normalize(mix(vec3(0.0, 1.0, 0.0), cross(fD, fR), 0.6));
        float flip = fract(fP.x * 0.137 + fP.z * 0.311) < 0.5 ? -1.0 : 1.0;
        fN = normalize(fR * position.x * 1.9 + vec3(0.0, 1.0, 0.0) * (position.y * 1.5 - 0.35) + fD * 0.62); vec3 objectNormal = fN;`)
      .replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalMatrix * fN;")
      .replace("#include <begin_vertex>", `
        vec2 cell = vec2(mod(aCell, 4.0), floor(aCell / 4.0)); vC = (cell + vec2(0.5 + (position.x * flip) * 0.97, 0.012 + position.y * 0.97)) / vec2(4.0, 2.0); vLow = position.y;
        float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
        vec3 transformed = (fR * position.x * sx + mix(vec3(0.0, 1.0, 0.0), fU, step(0.01, position.y)) * position.y * sy) / vec3(sx, sy, sx);
        float lv = texture2D(uMask, (floor(fP.xz / ${chunk.toFixed(1)}) + 0.5) / ${chunks.toFixed(1)}).r * 255.0;
        if (lv > 1.5) transformed *= 0.0;`); // (a near chunk draws this tree itself)
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uTrees; varying vec2 vC; varying float vLow;")
      .replace("#include <map_fragment>", `
        vec2 tx = vC * vec2(${(PX * 4).toFixed(1)}, ${(PX * 2).toFixed(1)}); float lod = max(0.0, 0.5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx)))));
        vec4 tr = texture2D(uTrees, vC, -0.6); if (tr.a * (1.0 + 0.22 * lod) < 0.46) discard;
        diffuseColor.rgb *= tr.rgb / max(tr.a, 0.05) * mix(0.62, 1.0, smoothstep(0.0, 0.5, vLow));`);
  };
  mat.customProgramCacheKey = () => "farTrees1";
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const pool = createPool(group, "far-trees", card, mat, { color: true, extra: { aCell: 1 }, receive: false });
  return {
    pool, mat,
    add(key, list) {
      const n = list.length, m = new Float32Array(n * 16), c = new Float32Array(n * 3), cell = new Float32Array(n);
      list.forEach((t, i) => {
        const raw = t.k.replace("tree:", ""), k = size[raw] ? raw : AS[raw] ?? "oak", S = SPECIES[k], w = t.s * size[k];
        m4.makeScale(w, w * (0.92 + h01(t.x, t.z, 4) * 0.2), w).setPosition(t.x, t.y - 0.25, t.z).toArray(m, i * 16);
        c4.set(raw === "bogtree" ? "#6d7a3c" : S.tints[Math.floor(h01(t.x, t.z, 1) * S.tints.length)]).multiplyScalar(0.84 + h01(t.x, t.z, 2) * 0.24);
        if (t.y > 200) c4.lerp(SNOW, 0.5);
        c4.toArray(c, i * 3), (cell[i] = KINDS.indexOf(k));
      });
      pool.add(key, { m, c, x: { aCell: cell } });
    },
    remove: (key) => pool.remove(key),
    dispose() { target.dispose(), mat.dispose(), card.dispose(); },
  };
}
