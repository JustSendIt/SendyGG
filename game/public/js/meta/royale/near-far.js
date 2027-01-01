// What stands in many places, the street lamps and the chests' gilding: whole where it's near you, and further off from a
// copy of it with fewer triangles (far.js: nothing wider than a dot is missing), all of each in one draw. For a headset's
// own chip: from a hill you see two hundred lamps and every chest there is, and each was drawn down to its last bevel.
//
//   const T = nearFar(mesh, cell)   mesh: a THREE.InstancedMesh, each of it at its place; cell: how fine the copy is, in meters
//   T.far                           the copies' own mesh, for beside it
//   T.set(i, matrix)                one of them has moved
//   T.sort(x, y, z)                 which are near, from here (only those that have crossed over are written)
import * as THREE from "three";
import { DOT, fewer } from "./far.js";
import { faced } from "./solids.js";

const GONE = new THREE.Matrix4().makeScale(0, 0, 0), M = new THREE.Matrix4();

export function nearFar(mesh, cell) {
  const { attributes: A, index } = mesh.geometry, n = mesh.instanceMatrix.count, geo = new THREE.BufferGeometry();
  const c = fewer({ position: A.position.array, normal: A.normal.array, color: A.color?.array ?? null, index: index?.array ?? null }, cell);
  for (const k of ["position", "normal", "color"]) if (c[k]) geo.setAttribute(k, new THREE.BufferAttribute(c[k], 3));
  faced(geo.setIndex(new THREE.BufferAttribute(c.index, 1)));
  const far = new THREE.InstancedMesh(geo, mesh.material, n), at = mesh.instanceMatrix.array.slice(), near = new Uint8Array(n).fill(1), from = (cell / DOT) ** 2;
  Object.assign(far, { name: `${mesh.name || "many"}-far`, castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow, renderOrder: mesh.renderOrder });
  for (let i = 0; i < n; i++) far.setMatrixAt(i, GONE);
  mesh.computeBoundingSphere(), (far.boundingSphere = mesh.boundingSphere.clone()); // (where all of them are, whichever draws them)
  const put = (i) => (M.fromArray(at, i * 16), mesh.setMatrixAt(i, near[i] ? M : GONE), far.setMatrixAt(i, near[i] ? GONE : M));
  const told = () => (mesh.instanceMatrix.needsUpdate = far.instanceMatrix.needsUpdate = true);
  return {
    far,
    set: (i, m) => (m.toArray(at, i * 16), put(i), told()),
    sort(x, y, z) {
      let other = false;
      for (let i = 0, o = 12; i < n; i++, o += 16) {
        const is = (at[o] - x) ** 2 + (at[o + 1] - y) ** 2 + (at[o + 2] - z) ** 2 < from ? 1 : 0;
        if (is !== near[i]) (near[i] = is), put(i), (other = true);
      }
      if (other) told();
    },
  };
}
