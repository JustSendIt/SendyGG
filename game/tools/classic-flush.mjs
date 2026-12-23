// The Playground's classic buildings (public/models/meta/classic/, manifest.classic.json: the landmarks as they were
// before the exteriors pass) stood on the old Send tile, 0.46 m up, so you stepped up onto every one of them (world.js
// puts the tile's collider at the Door node's height). The owner, 2026-12-08: "make sure no inside of a building has a
// floor that is raised". This sinks each classic model into the ground until its Door node (the floor at its door, the
// tile's top) stands at FLOOR, as the Crystal Palace world's buildings do (parts_arch.py PH): the tile's sides go under
// the ground, its rim light at the ground's edge, and the building on it comes down by as much. Nothing else of the old
// look changes.
//
// How: every model has one root with no transform, and its parts (the Door and Emblem empties among them) hang off it
// directly; each of those parts comes down, and so does every key of an animation that moves one of them (an Idle's
// bobbing rocket), so the clip plays as before, lower. Run again it does nothing (each model is already flush).
//
//   node game/tools/classic-flush.mjs [--check]     --check: exit 1 if a classic model's floor isn't flush yet
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "models", "meta", "classic");
export const FLOOR = 0.03; // m (model): the tile's top, as parts_arch.py's PH

/** A GLB's parts: its JSON and its binary chunk (a copy you can write into). */
export function readGlb(file) {
  const g = readFileSync(file);
  const jl = g.readUInt32LE(12);
  const j = JSON.parse(g.subarray(20, 20 + jl).toString());
  const bin = Buffer.from(g.subarray(20 + jl + 8, 20 + jl + 8 + g.readUInt32LE(20 + jl)));
  return { j, bin };
}

/** A GLB from its JSON and binary chunk (each padded to 4 bytes: the JSON with spaces, the binary with zeros). */
export function writeGlb(file, j, bin) {
  let js = Buffer.from(JSON.stringify(j));
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const bn = bin.length % 4 ? Buffer.concat([bin, Buffer.alloc(4 - (bin.length % 4))]) : bin;
  const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  head.write("glTF", 0), head.writeUInt32LE(2, 4), head.writeUInt32LE(12 + 8 + js.length + 8 + bn.length, 8);
  jh.writeUInt32LE(js.length, 0), jh.write("JSON", 4);
  bh.writeUInt32LE(bn.length, 0), bh.write("BIN\0", 4);
  writeFileSync(file, Buffer.concat([head, jh, js, bh, bn]));
}

/** Sinks one classic model so its Door stands at FLOOR: how far it came down (0 if it was flush already). */
export function flush(file, { write = true } = {}) {
  const { j, bin } = readGlb(file);
  const roots = j.scenes[j.scene ?? 0].nodes;
  if (roots.length !== 1) throw new Error(`${path.basename(file)}: ${roots.length} roots, expected one`);
  const root = j.nodes[roots[0]];
  if (root.matrix || root.translation || root.rotation || root.scale) throw new Error(`${path.basename(file)}: its root has a transform`);
  const parts = root.children ?? [];
  const door = parts.map((i) => j.nodes[i]).find((n) => /(^|_)Door$/.test(n.name ?? ""));
  if (!door) throw new Error(`${path.basename(file)}: no Door under its root`);
  const drop = (door.translation?.[1] ?? 0) - FLOOR;
  if (drop < 1e-4) return 0;
  if (!write) return drop;
  for (const i of parts) {
    const n = j.nodes[i];
    if (n.matrix) n.matrix[13] -= drop;
    else n.translation = [n.translation?.[0] ?? 0, (n.translation?.[1] ?? 0) - drop, n.translation?.[2] ?? 0];
  }
  // the keys of the clips that move those parts: each key's y down as much (each accessor once)
  const keys = new Set();
  for (const a of j.animations ?? []) for (const c of a.channels) if (c.target.path === "translation" && parts.includes(c.target.node)) keys.add(a.samplers[c.sampler].output);
  for (const ai of keys) {
    const acc = j.accessors[ai], v = j.bufferViews[acc.bufferView];
    if (acc.type !== "VEC3" || acc.componentType !== 5126) throw new Error(`${path.basename(file)}: a translation clip that isn't float VEC3`);
    const stride = v.byteStride ?? 12, off = (v.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    for (let k = 0; k < acc.count; k++) bin.writeFloatLE(bin.readFloatLE(off + k * stride + 4) - drop, off + k * stride + 4);
    if (acc.min) acc.min[1] -= drop;
    if (acc.max) acc.max[1] -= drop;
  }
  writeGlb(file, j, bin);
  return drop;
}

export const SILL = { lip: 0.015, top: 0.16, out: 1.8, side: 1.0 }; // m (model): a sill is pressed to `lip` over the floor if its top is under `top`
// (where a building's way to its door is more than a sill: the Bribery Den's crooked slab; the Train station's track bed
// round its door (its sand, the whole of it, so it stays level); the NFT Loan temple's portico, its stylobate and steps up to its door, pressed to the
// ground as the Crystal Palace world's temple has none, its columns standing on the ground)
export const SILL_AT = { bribe: { top: 0.2 }, train: { top: 0.16, mats: ["Toy_Sand"], everywhere: true }, nftLoan: { top: 0.86, side: 4.6, out: 2.6 } };
/**
 * The old door's sill: a slab 8 cm (model) over the tile in front of every painted door, where you walk up to it.
 * Each vertex of the merged body in front of the door face (Door node 0.9 m out from it), out to `out` past the Door
 * node and as wide as the doorway and `side` more, between the floor and `top` over it, comes down to `lip` over the
 * floor: the slab is a plate, flush, and nothing taller (a post's foot is at the floor already) changes. How many moved.
 */
export function pressSill(file, doorway = [2.2, 3.2], { write = true, at = {} } = {}) {
  const S = { ...SILL, ...at };
  const { j, bin } = readGlb(file);
  const root = j.nodes[j.scenes[j.scene ?? 0].nodes[0]], parts = root.children ?? [];
  const door = parts.map((i) => j.nodes[i]).find((n) => /(^|_)Door$/.test(n.name ?? ""));
  const [dx, dy, dz] = door.translation;
  const half = doorway[0] / 2 + S.side, face = dz - 0.9;
  let moved = 0;
  const done = new Set(), p = new THREE.Vector3();
  // every mesh under the root, wherever it hangs (a rug under an animated group too): its vertices in the root's frame
  const walk = (i, parent) => {
    const n = j.nodes[i], m = new THREE.Matrix4();
    if (n.matrix) m.fromArray(n.matrix);
    else m.compose(new THREE.Vector3(...(n.translation ?? [0, 0, 0])), new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(n.scale ?? [1, 1, 1])));
    m.premultiply(parent);
    if (n.mesh != null && !/Door[LR]|_Fx/i.test(n.name ?? "")) {
      const inv = m.clone().invert();
      for (const pr of j.meshes[n.mesh].primitives) {
        if (S.mats && !S.mats.includes(j.materials[pr.material]?.name)) continue;
        const ai = pr.attributes.POSITION;
        if (done.has(ai)) continue;
        done.add(ai);
        const acc = j.accessors[ai], v = j.bufferViews[acc.bufferView], stride = v.byteStride ?? 12, off = (v.byteOffset ?? 0) + (acc.byteOffset ?? 0);
        for (let k = 0; k < acc.count; k++) {
          const o = off + k * stride;
          p.set(bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)).applyMatrix4(m);
          if ((!S.everywhere && (Math.abs(p.x - dx) > half || p.z < face - 0.01 || p.z > dz + S.out)) || p.y <= dy + S.lip + 1e-4 || p.y > dy + S.top) continue;
          p.y = dy + S.lip;
          p.applyMatrix4(inv);
          bin.writeFloatLE(p.x, o), bin.writeFloatLE(p.y, o + 4), bin.writeFloatLE(p.z, o + 8);
          moved++;
        }
      }
    }
    for (const c of n.children ?? []) walk(c, m);
  };
  for (const i of parts) walk(i, new THREE.Matrix4());
  if (moved && write) writeGlb(file, j, bin);
  return moved;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const files = readdirSync(DIR).filter((f) => f.endsWith(".glb")).sort();
  const moved = [], sills = [];
  for (const f of files) {
    const d = flush(path.join(DIR, f), { write: !check });
    if (d) moved.push(`${f} ${d.toFixed(3)} m`);
    // (a model still to sink is pressed once it has: the sill is found from its Door)
    // (every door's sill, then what's more than a sill where a building has it)
    const at = SILL_AT[f.replace(/^place-|\.glb$/g, "")], file = path.join(DIR, f);
    const n = d && check ? 0 : pressSill(file, undefined, { write: !check }) + (at ? pressSill(file, undefined, { write: !check, at }) : 0);
    if (n) sills.push(`${f} ${n}`);
  }
  if (check) {
    if (moved.length || sills.length) (console.log(`not flush: ${[...moved, ...sills.map((s) => `${s} sill vertices`)].join(", ")}`), process.exit(1));
    console.log(`all ${files.length} classic models flush`);
  } else
    console.log(
      `${moved.length ? `sank ${moved.length} of ${files.length}: ${moved.slice(0, 3).join(", ")}${moved.length > 3 ? ", …" : ""}` : `all ${files.length} already sunk`}; ` +
        `${sills.length ? `pressed the sills of ${sills.length}` : "no sill to press"}`,
    );
}
