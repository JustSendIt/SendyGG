// Many small things drawn as one. A mitten with its controller's buttons on it is thirteen of them, and three.js goes
// through every single one, for each eye, in every picture. Here they're one mesh with one look: each thing's own color, the
// light it gives off and how rough it is stand in its points, and when one of them moves or lights up only its own points
// are written anew. (Nothing of the group itself is drawn: it's what the one mesh is made from.)
import * as THREE from "three";

const M = new THREE.Matrix4(), N = new THREE.Matrix3(), V = new THREE.Vector3(), C = new THREE.Color();
const MANY = 24; // changes no picture has taken yet (the thing's out of view): from here on all of its points go at once

/** The look they share. map: the picture all of them have (its white parts take a thing's own color, and glow in its own). */
function look(map) {
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: "#ffffff", vertexColors: true, transparent: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 own;\nvarying vec4 vOwn;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvOwn = own;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 vOwn;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = vOwn.w;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vOwn.rgb;");
  };
  m.customProgramCacheKey = () => "as-one";
  return m;
}
const looks = new WeakMap(), lookOf = (map) => looks.get(map) ?? looks.set(map, look(map)).get(map);

/**
 * All the meshes in `group` as one: each has a MeshStandardMaterial of a plain color, and its place on `map` (white, where
 * it has no picture). → { mesh, moved(o), painted(o), only(n) }: one of them has moved, or has another look; only the
 * first n are drawn.
 */
export function asOne(group, map) {
  const parts = new Map(), index = [], uvs = [];
  let points = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    const { position, uv } = o.geometry.attributes, from = points, at = index.length;
    for (const i of o.geometry.index.array) index.push(from + i);
    for (let i = 0; i < position.count; i++) uvs.push(uv.getX(i), uv.getY(i));
    points += position.count;
    parts.set(o, { o, from, n: position.count, end: index.length, at });
  });
  const row = (k, size) => {
    const a = new THREE.BufferAttribute(new Float32Array(points * size), size);
    return g.setAttribute(k, a.setUsage(THREE.DynamicDrawUsage)), a; // (dynamic: vr/thin.js takes none apart whose points move)
  };
  const g = new THREE.BufferGeometry(), P = row("position", 3), D = row("normal", 3), K = row("color", 3), O = row("own", 4);
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)), g.setIndex(index);
  const write = (a, p) => {
    if (a.updateRanges.length >= MANY) a.clearUpdateRanges(), a.addUpdateRange(0, a.array.length);
    else a.addUpdateRange(p.from * a.itemSize, p.n * a.itemSize);
    a.needsUpdate = true;
  };
  /** Its points where it is in the group now. */
  function moved(o) {
    const p = parts.get(o), { position, normal } = o.geometry.attributes;
    o.updateMatrix(), M.copy(o.matrix);
    for (let up = o.parent; up && up !== group; up = up.parent) up.updateMatrix(), M.premultiply(up.matrix);
    N.getNormalMatrix(M);
    for (let i = 0, at = p.from * 3; i < p.n; i++, at += 3) V.fromBufferAttribute(position, i).applyMatrix4(M).toArray(P.array, at), V.fromBufferAttribute(normal, i).applyMatrix3(N).normalize().toArray(D.array, at);
    write(P, p), write(D, p);
  }
  /** And as its material has it now. */
  function painted(o) {
    const p = parts.get(o), { color, emissive, emissiveIntensity, roughness } = o.material;
    C.copy(emissive).multiplyScalar(emissiveIntensity);
    for (let i = p.from; i < p.from + p.n; i++) color.toArray(K.array, i * 3), C.toArray(O.array, i * 4), (O.array[i * 4 + 3] = roughness);
    write(K, p), write(O, p);
  }
  for (const o of parts.keys()) moved(o), painted(o);
  for (const a of [P, D, K, O]) a.clearUpdateRanges(); // (it goes to the chip whole, the first time)
  g.computeBoundingSphere(), (g.boundingSphere.radius *= 1.1);
  const ends = [...parts.values()].map((p) => p.end);
  return {
    mesh: new THREE.Mesh(g, lookOf(map)),
    moved,
    painted,
    only: (n = ends.length) => g.setDrawRange(0, ends[Math.min(n, ends.length) - 1]),
  };
}
