// Sendy Universe's landmarks as the 3D world bakes them (public/js/meta/bake.js): every building's real doorway and the
// leaves that close it (the DoorOpen clip, slid by hand), its idle part and window panes for neon.js's shader (the `fx`
// attribute), its ambient occlusion in the colours, and not one draw call more for any of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { bakeInPlace } from "../../public/js/meta/bake.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(here, "../../public/models/meta");
const man = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8"));
const src = JSON.parse(fs.readFileSync(path.join(here, "../../assets-src/landmarks.json"), "utf8"));
async function load(file) {
  const buf = fs.readFileSync(path.join(DIR, file));
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
}
const gate = (id) => src.landmarks[id].parts.some((p) => p.p === "door" && p.style === "gate");

test("every landmark has a doorway of at least 3 × 3.5 m; all but the open-air gates close it with leaves that DoorOpen slides", async () => {
  for (const [id, e] of Object.entries(man.landmarks)) {
    assert.ok(e.doorway?.[0] >= 2.99 && e.doorway?.[1] >= 3.49, `${id}: doorway ${e.doorway}`);
    assert.equal(e.clips?.includes("DoorOpen") ?? false, !gate(id), `${id}: clips ${e.clips}`);
  }
});

test("the bake: no draw call for the leaves or the moving parts, the door opens and shuts, the shader's parts and the AO are in", async () => {
  const kinds = new Set();
  let plain = 0;
  for (const [id, e] of Object.entries(man.landmarks)) {
    const gltf = await load(e.file);
    // the ambient occlusion: every mesh carries it, and it shades something
    let ao = 1;
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      assert.ok(o.geometry.attributes._ao, `${id}: ${o.name} has no _AO`);
      for (const v of o.geometry.attributes._ao.array) ao = Math.min(ao, v);
    });
    assert.ok(ao < 0.9, `${id}: nothing occluded`);
    const root = gltf.scene.clone(true);
    const idle = gltf.animations.filter((c) => c.name === "Idle");
    // the draw calls: one per surface kind under the root and under each node the Idle clip moves, as before the doors
    const anchors = new Set(["root", ...idle.flatMap((c) => c.tracks.map((t) => t.name.split(".")[0]))]);
    const b = bakeInPlace(root, { clips: gltf.animations });
    const meshes = [];
    root.traverse((o) => o.isMesh && meshes.push(o));
    assert.equal(b.calls, meshes.length);
    for (const m of meshes) assert.ok(anchors.has(m.parent === root ? "root" : m.parent.name), `${id}: ${m.name} drawn on its own`);
    assert.ok(b.calls <= anchors.size * 4, `${id}: ${b.calls} draws`);
    // the idle part and the panes: fx on the vertices of their meshes only, its kind one neon.js moves
    let moving = 0;
    for (const m of meshes) {
      const fx = m.geometry.attributes.fx;
      if (!fx) continue;
      for (let i = 3; i < fx.array.length; i += 4) {
        const k = fx.array[i];
        assert.ok([0, 1, 2, 3, 4, 5, 9].includes(k), `${id}: fx kind ${k}`);
        if (k > 0 && k < 9) moving++, kinds.add(k);
      }
    }
    // (lend and earn idle with nothing: theirs was a windmill on the roof, and the owner had them taken off, 2026-12-11)
    if (e.category === "lend" || e.category === "earn") assert.equal(moving, 0, `${id} (${e.category}): nothing turns on its roof`), plain++;
    else assert.ok(moving > 0, `${id} (${e.category}): nothing idles`);
    for (const m of meshes) assert.ok(!m.geometry.attributes._ao, `${id}: the bake keeps _AO in the colours, not as an attribute`);
    // the door: open slides every leaf vertex at least half the opening's width; shut puts each back where it was
    if (gate(id)) {
      assert.equal(b.door, null);
      continue;
    }
    const before = meshes.map((m) => m.geometry.attributes.position.array.slice());
    b.door.set(1);
    let far = 0, changed = 0;
    meshes.forEach((m, j) => {
      const a = m.geometry.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) {
        const d = Math.hypot(a[i] - before[j][i], a[i + 1] - before[j][i + 1], a[i + 2] - before[j][i + 2]);
        if (d > 1e-5) changed++, (far = Math.max(far, d));
      }
    });
    assert.ok(changed > 0 && far >= e.doorway[0] / 2 - 0.05, `${id}: the leaves moved ${far.toFixed(2)} m`);
    b.door.set(0);
    meshes.forEach((m, j) => {
      const a = m.geometry.attributes.position.array;
      for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - before[j][i]) < 1e-4, `${id}: the door shut where it was`);
    });
  }
  for (const k of [1, 3, 4, 5]) assert.ok(kinds.has(k), `some landmark idles with kind ${k}`);
  assert.ok(!kinds.has(2), "no windmill on any roof (kind 2, a turn about the front, was only ever theirs)");
  assert.ok(plain >= 15, `${plain} lend and earn landmarks`);
});
