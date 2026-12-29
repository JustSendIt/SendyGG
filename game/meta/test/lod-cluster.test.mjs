// A part made coarse for the distance (lod.js cluster) is worked out with whole-number tables: to the last digit what it
// was when every corner had a line of text for a key.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { cluster } from "../../public/js/meta/lod.js";

/** As it was (before 2026-12-29). */
function before(geo, cell) {
  const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
  const keyOf = new Map(), remap = new Uint32Array(P.count);
  const pos = [], nor = [], cnt = [], col = C ? [] : undefined;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const k = `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
    let v = keyOf.get(k);
    if (v === undefined) {
      v = cnt.length;
      keyOf.set(k, v);
      pos.push(0, 0, 0);
      nor.push(0, 0, 0);
      cnt.push(0);
      if (C) col.push(0, 0, 0);
    }
    pos[v * 3] += x;
    pos[v * 3 + 1] += y;
    pos[v * 3 + 2] += z;
    if (N) (nor[v * 3] += N.getX(i)), (nor[v * 3 + 1] += N.getY(i)), (nor[v * 3 + 2] += N.getZ(i));
    if (C) (col[v * 3] += C.getX(i)), (col[v * 3 + 1] += C.getY(i)), (col[v * 3 + 2] += C.getZ(i));
    cnt[v]++;
    remap[i] = v;
  }
  for (let v = 0; v < cnt.length; v++) for (let c = 0; c < 3; c++) (pos[v * 3 + c] /= cnt[v]), C && (col[v * 3 + c] /= cnt[v]);
  const src = geo.index ? geo.index.array : Array.from({ length: P.count }, (_, i) => i);
  const index = [], seen = new Set();
  for (let i = 0; i + 2 < src.length; i += 3) {
    const a = remap[src[i]], b = remap[src[i + 1]], c = remap[src[i + 2]];
    if (a === b || b === c || a === c) continue;
    const k = a < b && a < c ? `${a},${b},${c}` : b < c ? `${b},${c},${a}` : `${c},${a},${b}`;
    if (seen.has(k)) continue;
    seen.add(k);
    index.push(a, b, c);
  }
  const face = new Float32Array(nor.length);
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    va.fromArray(pos, index[i] * 3);
    vb.fromArray(pos, index[i + 1] * 3);
    vc.fromArray(pos, index[i + 2] * 3);
    vb.sub(va);
    vc.sub(va);
    vb.cross(vc);
    for (const j of [index[i], index[i + 1], index[i + 2]]) (face[j * 3] += vb.x), (face[j * 3 + 1] += vb.y), (face[j * 3 + 2] += vb.z);
  }
  for (let v = 0; v < cnt.length; v++) {
    va.fromArray(nor, v * 3);
    if (va.length() < 0.35 * cnt[v]) va.fromArray(face, v * 3);
    va.normalize();
    va.toArray(nor, v * 3);
  }
  return { pos, nor, index, col };
}
const colored = (g, size = 3) => {
  const n = g.attributes.position.count, c = new Float32Array(n * size);
  for (let i = 0; i < c.length; i++) c[i] = (Math.sin(i * 12.9898) * 43758.5453) % 1;
  g.setAttribute("color", new THREE.BufferAttribute(c, size));
  return g;
};
const thin = () => new THREE.BoxGeometry(2, 0.01, 1, 40, 1, 20); // (its two faces' normals cancel out)
const packed = () => {
  const g = new THREE.TorusKnotGeometry(1, 0.3, 90, 12), P = g.attributes.position, N = g.attributes.normal, d = new Float32Array(P.count * 6), n8 = new Int8Array(P.count * 3);
  for (let i = 0; i < P.count; i++) for (let c = 0; c < 3; c++) (d[i * 6 + c] = P.getComponent(i, c)), (n8[i * 3 + c] = Math.round(N.getComponent(i, c) * 127));
  g.setAttribute("position", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(d, 6), 3, 0));
  g.setAttribute("normal", new THREE.BufferAttribute(n8, 3, true));
  return g;
};
const shapes = {
  ball: () => new THREE.SphereGeometry(1.3, 60, 40),
  "ball, no index": () => new THREE.SphereGeometry(0.7, 40, 30).toNonIndexed(),
  "a thin board": thin,
  "colors of its own": () => colored(new THREE.TorusGeometry(2, 0.5, 24, 90)),
  "colors with an alpha": () => colored(new THREE.CylinderGeometry(0.4, 1, 3, 48, 20), 4),
  "no normals": () => (new THREE.IcosahedronGeometry(1.1, 12).deleteAttribute("normal")),
  "far from the middle": () => new THREE.TorusKnotGeometry(3, 0.8, 200, 20).translate(-812.25, 140.5, 2210.75),
  packed,
};

test("a part made coarse is to the last digit what it always was", () => {
  for (const [name, make] of Object.entries(shapes))
    for (const cell of [0.03, 0.08, 0.4]) {
      const was = before(make(), cell), r = cluster(make(), cell), is = { pos: [...r.pos], nor: [...r.nor], index: r.index, col: r.col && [...r.col] };
      assert.ok(was.index.length > 3, `${name} at ${cell}: something left to compare`);
      assert.deepEqual(is, was, `${name} at ${cell} m`);
    }
});
test("and it takes a fraction of the time", () => {
  const g = new THREE.TorusKnotGeometry(2, 0.5, 700, 60), ms = (fn) => {
    let best = Infinity;
    for (let i = 0; i < 4; i++) {
      const t = performance.now();
      fn(g, 0.06);
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };
  const was = ms(before), is = ms(cluster);
  console.log(`  ${g.attributes.position.count} corners: ${was.toFixed(1)} ms before, ${is.toFixed(1)} ms now`);
  assert.ok(is < was * 0.7, `${is.toFixed(1)} ms against ${was.toFixed(1)}`);
});
