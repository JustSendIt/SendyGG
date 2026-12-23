// One body, one draw. A creature's model is twenty little parts (eyes, pupils, hands, a flower…), each with its own
// material, and drawn one by one it cost twenty draws, and twenty more for its shadow. Here its parts are welded into one
// skinned mesh: every part keeps to the joint it hangs from (rigidly: one bone a vertex), its color, roughness, metal and
// glow go into the vertices, and one material draws them all. The joints stay where they were, under their own names, so
// clips, poses and whatever finds a part by name work as before.
//
//   weld(root, clips, { key, joints, rim })  → { mesh, material, dispose }, or null (nothing to weld: left as it was).
//                                              A part with a texture, a see-through one or a skinned one stays a part, with
//                                              a material of its own. `key` (the loaded model) shares the geometry.
import * as THREE from "three";
import { rimify } from "./mats.js";

const shared = new WeakMap(); // key → { geometry, joints: [name], sphere }
const inv = new THREE.Matrix4(), M = new THREE.Matrix4(), N3 = new THREE.Matrix3(), v = new THREE.Vector3();

const matsOf = (o) => [o.material].flat();
const plain = (m) => (m.isMeshStandardMaterial || m.isMeshBasicMaterial) && !m.map && !m.normalMap && !m.emissiveMap && !m.roughnessMap && !m.metalnessMap && !m.alphaMap && !m.transparent && !m.alphaTest && !m.vertexColors;

function build(root, meshes, isJoint) {
  const joints = [root], pos = [], nor = [], col = [], glow = [], surf = [], bone = [], idx = [], c = new THREE.Color(), e = new THREE.Color(), box = new THREE.Box3();
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const o of meshes) {
    let j = o;
    while (j !== root && !isJoint(j)) j = j.parent;
    let b = joints.indexOf(j);
    if (b < 0) b = joints.push(j) - 1;
    M.multiplyMatrices(inv.copy(j.matrixWorld).invert(), o.matrixWorld);
    N3.getNormalMatrix(M);
    const g = o.geometry, P = g.attributes.position, A = g.attributes.normal, at = pos.length / 3, flip = M.determinant() < 0;
    const list = matsOf(o), of = new Array(P.count).fill(0);
    if (list.length > 1) for (const gr of g.groups) for (let i = gr.start; i < gr.start + gr.count; i++) of[g.index ? g.index.getX(i) : i] = gr.materialIndex;
    for (let i = 0; i < P.count; i++) {
      const m = list[of[i]], basic = m.isMeshBasicMaterial;
      v.fromBufferAttribute(P, i).applyMatrix4(M), pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).applyMatrix4(rootInv), box.expandByPoint(v);
      v.fromBufferAttribute(A, i).applyMatrix3(N3).normalize(), nor.push(v.x, v.y, v.z);
      basic ? c.setRGB(0, 0, 0) : c.copy(m.color), basic ? e.copy(m.color) : e.copy(m.emissive).multiplyScalar(m.emissiveIntensity);
      col.push(c.r, c.g, c.b), glow.push(e.r, e.g, e.b), surf.push(basic ? 1 : m.roughness, basic ? 0 : m.metalness), bone.push(b, 0, 0, 0);
    }
    const n = g.index ? g.index.count : P.count, at3 = (i) => at + (g.index ? g.index.getX(i) : i);
    for (let i = 0; i + 2 < n; i += 3) idx.push(at3(i), at3(i + (flip ? 2 : 1)), at3(i + (flip ? 1 : 2)));
  }
  const geometry = new THREE.BufferGeometry(), count = pos.length / 3, weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weight[i * 4] = 1;
  for (const [k, a, n] of [["position", pos, 3], ["normal", nor, 3], ["color", col, 3], ["aGlow", glow, 3], ["aSurf", surf, 2]]) geometry.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(bone, 4)), geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4)), geometry.setIndex(idx);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  sphere.radius *= 1.5; // (a hop's stretch, an arm held out)
  return { geometry, joints: joints.map((o) => (o === root ? null : o.name)), sphere };
}

function bodyMaterial(rim) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, name: "Welded" });
  if (rim) rimify(m, rim, 0.28);
  const was = m.onBeforeCompile, key = m.customProgramCacheKey?.() ?? "";
  m.onBeforeCompile = (sh, r) => {
    was?.call(m, sh, r);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aGlow; attribute vec2 aSurf; varying vec3 vGlow; varying vec2 vSurf;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aGlow; vSurf = aSurf;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGlow; varying vec2 vSurf;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = vSurf.x;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = vSurf.y;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;");
  };
  m.customProgramCacheKey = () => `weld|${key}`;
  return m;
}

export function weld(root, clips = [], { key = root, joints: extra = null, rim = null } = {}) {
  const meshes = [], rest = [];
  root.traverse((o) => o.isMesh && (o.isSkinnedMesh || o.isInstancedMesh || o.morphTargetInfluences?.length || !o.geometry.attributes.normal || !matsOf(o).every(plain) ? rest : meshes).push(o));
  if (meshes.length < 2) return null;
  for (const o of rest) { const own = matsOf(o).map((m) => (rim && !/^Neon_/i.test(m.name ?? "") ? rimify(m.clone(), rim, 0.28) : m.clone())); o.material = Array.isArray(o.material) ? own : own[0]; }
  let W = shared.get(key);
  if (!W) {
    const moved = new Set(clips.flatMap((cl) => cl.tracks.map((t) => THREE.PropertyBinding.parseTrackName(t.name).nodeName)));
    shared.set(key, (W = build(root, meshes, (o) => moved.has(o.name) || Boolean(extra?.test(o.name)))));
  }
  const casts = meshes.some((o) => o.castShadow), takes = meshes.some((o) => o.receiveShadow);
  for (const o of meshes) { // (the part goes, its joint stays: same name, same place, same children)
    const n = new THREE.Object3D();
    n.name = o.name, n.position.copy(o.position), n.quaternion.copy(o.quaternion), n.scale.copy(o.scale), n.visible = o.visible;
    for (const k of [...o.children]) n.add(k);
    const p = o.parent, i = p.children.indexOf(o);
    p.remove(o), p.add(n), p.children.splice(i, 0, p.children.pop());
  }
  const bones = W.joints.map((name) => (name === null ? root : root.getObjectByName(name)));
  if (bones.some((b) => !b)) throw new Error("weld: a joint went missing");
  const material = bodyMaterial(rim), mesh = new THREE.SkinnedMesh(W.geometry, material), skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
  mesh.name = "Welded", mesh.castShadow = casts, mesh.receiveShadow = takes;
  mesh.boundingSphere = W.sphere.clone(); // (in the root's own space, where the mesh stands)
  root.add(mesh);
  mesh.bind(skeleton, new THREE.Matrix4());
  return { mesh, material, dispose: () => (skeleton.dispose(), material.dispose(), rest.forEach((o) => matsOf(o).forEach((m) => m.dispose()))) };
}
