// The lands' instanced pools: one geometry and material drawn once for every copy anywhere, its copies added and taken
// back by key as chunks come and go (the slots of one taken back are reused), only the changed span sent up a frame.
// The Sendlands' scenery draws with them (scenery.js), and Send Royale's island (royale/island3d.js).
//
//   const pool = createPool(group, name, geometry, material, { color, extra: { aTint: 3 }, cast, receive, depth })
//   pool.add(key, { m: Float32Array (16 a copy), c?: colours (3 a copy), x?: { aTint: … } });  pool.remove(key)
//   flushPools()   once a frame, after the adds and removes
import * as THREE from "three";

const DIRTY = new Set(); // pools with slots to send up this frame
/** Sends up every pool's changed slots (once a frame: scenery's own update does, and any other land drawing with them). */
export function flushPools() {
  for (const p of DIRTY) p.flush();
  DIRTY.clear();
}

/** An instanced pool of one geometry (Send Royale's island draws its trees with these too: royale/island3d.js). */
export function createPool(group, name, src, mat, { color = false, extra = {}, cast = false, receive = true, depth = null } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.index = src.index;
  for (const [k, a] of Object.entries(src.attributes)) geo.setAttribute(k, a);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  let cap = 0, top = 0, live = 0, mesh = null, M = null, Cc = null;
  const X = Object.fromEntries(Object.keys(extra).map((k) => [k, null]));
  const byKey = new Map(); // key → [start, count]
  const holes = []; // [start, count], sorted by start, never touching
  function grow(need) {
    if (need <= cap) return;
    let nc = Math.max(32, cap);
    while (nc < need) nc *= 2;
    const m = new Float32Array(nc * 16);
    if (M) m.set(M.subarray(0, top * 16));
    M = m;
    if (!mesh) {
      mesh = new THREE.InstancedMesh(geo, mat, 0);
      mesh.name = `land-${name}`;
      mesh.frustumCulled = false;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      if (depth) mesh.customDepthMaterial = depth;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(M, 16).setUsage(THREE.DynamicDrawUsage);
    lo = Infinity; hi = -Infinity; // (a new buffer goes up whole)
    if (color) {
      const c = new Float32Array(nc * 3);
      if (Cc) c.set(Cc.subarray(0, top * 3));
      Cc = c;
      mesh.instanceColor = new THREE.InstancedBufferAttribute(Cc, 3).setUsage(THREE.DynamicDrawUsage);
    }
    for (const [k, size] of Object.entries(extra)) {
      const a = new Float32Array(nc * size);
      if (X[k]) a.set(X[k].subarray(0, top * size));
      X[k] = a;
      geo.setAttribute(k, new THREE.InstancedBufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage));
    }
    cap = nc;
  }
  /** Marks slots [at, at+k) for upload (flush() sends one range a frame: the span of what changed). */
  let lo = Infinity, hi = -Infinity;
  function dirty(at, k) {
    if (k > 0) (lo = Math.min(lo, at)), (hi = Math.max(hi, at + k));
    mesh.count = top;
    mesh.visible = live > 0;
    DIRTY.add(api);
  }
  function flush() {
    if (!(hi > lo) || !mesh) return;
    const k = Math.min(hi, cap) - lo;
    mesh.instanceMatrix.addUpdateRange(lo * 16, k * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (color) (mesh.instanceColor.addUpdateRange(lo * 3, k * 3), (mesh.instanceColor.needsUpdate = true));
    for (const [x, size] of Object.entries(extra)) { const a = geo.attributes[x]; a.addUpdateRange(lo * size, k * size); a.needsUpdate = true; }
    lo = Infinity;
    hi = -Infinity;
  }
  const api = {
    flush,
    get count() { return live; },
    get mesh() { return mesh; },
    has: (key) => byKey.has(key),
    add(key, d) {
      const k = d.m.length / 16;
      if (!k || byKey.has(key)) return;
      let at = -1;
      for (let i = 0; i < holes.length; i++) if (holes[i][1] >= k) { at = holes[i][0]; holes[i][0] += k; holes[i][1] -= k; if (!holes[i][1]) holes.splice(i, 1); break; }
      if (at < 0) { grow(top + k); at = top; top += k; }
      M.set(d.m, at * 16);
      if (color) Cc.set(d.c, at * 3);
      for (const [x, size] of Object.entries(extra)) X[x].set(d.x[x], at * size);
      byKey.set(key, [at, k]);
      live += k;
      dirty(at, k);
    },
    remove(key) {
      const b = byKey.get(key);
      if (!b) return;
      byKey.delete(key);
      const [at, k] = b;
      M.fill(0, at * 16, (at + k) * 16);
      live -= k;
      // its slots become a gap (joined to the gaps either side); a gap at the end just shortens the pool
      let i = 0;
      while (i < holes.length && holes[i][0] < at) i++;
      holes.splice(i, 0, [at, k]);
      if (i + 1 < holes.length && holes[i][0] + holes[i][1] === holes[i + 1][0]) (holes[i][1] += holes[i + 1][1]), holes.splice(i + 1, 1);
      if (i > 0 && holes[i - 1][0] + holes[i - 1][1] === holes[i][0]) (holes[i - 1][1] += holes[i][1]), holes.splice(i, 1);
      const last = holes[holes.length - 1];
      if (last && last[0] + last[1] === top) (top = last[0]), holes.pop();
      dirty(at, Math.min(k, Math.max(0, top - at)) || 0);
      mesh.count = top;
    },
    bytes: () => cap * (64 + (color ? 12 : 0) + Object.values(extra).reduce((s, v) => s + v * 4, 0)),
  };
  return api;
}
