#!/usr/bin/env node
// Writes public/models/meta/prop-neonPalm.glb from public/js/meta/palm.js (the palm's one description): four primitives
// (trunk, fronds, and the two neons by the factory's material names), colours in COLOR_0. Run it after changing palm.js;
// meta/test/palm.test.mjs holds the file to it. `--check` only says whether it is up to date.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { PALM_NEON, palmParts } from "../public/js/meta/palm.js";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "models", "meta", "prop-neonPalm.glb");
const MATS = { trunk: ["Toy_PalmTrunk", 0.7], frond: ["Toy_PalmFrond", 0.5], magenta: ["Neon_Magenta"], cyan: ["Neon_Cyan"] };

/** The palm as a .glb's bytes. */
export function palmGLB() {
  const P = palmParts("full"), views = [], accessors = [], primitives = [], materials = [], chunks = [];
  let at = 0;
  const put = (arr, target, acc) => {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (b.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: at, byteLength: b.length, target });
    chunks.push(b, Buffer.alloc(pad));
    at += b.length + pad;
    accessors.push({ bufferView: views.length - 1, ...acc });
    return accessors.length - 1;
  };
  for (const [k, [name, rough]] of Object.entries(MATS)) {
    const B = P[k], n = B.p.length / 3, neon = /^Neon_/.test(name), p = Float32Array.from(B.p), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) (lo[i % 3] = Math.min(lo[i % 3], p[i])), (hi[i % 3] = Math.max(hi[i % 3], p[i]));
    const attributes = { POSITION: put(p, 34962, { componentType: 5126, count: n, type: "VEC3", min: lo, max: hi }) };
    attributes.NORMAL = put(Float32Array.from(B.n), 34962, { componentType: 5126, count: n, type: "VEC3" });
    if (!neon) {
      const c = new Uint8Array(n * 4).fill(255);
      for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) c[i * 4 + j] = Math.round(Math.min(1, Math.max(0, B.c[i * 3 + j])) * 255);
      attributes.COLOR_0 = put(c, 34962, { componentType: 5121, normalized: true, count: n, type: "VEC4" });
    }
    const indices = put(Uint16Array.from(B.i), 34963, { componentType: 5123, count: B.i.length, type: "SCALAR" });
    const rgb = neon ? new THREE.Color(PALM_NEON[k]).toArray() : [1, 1, 1];
    materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: rough ?? 0.5 }, ...(neon ? { emissiveFactor: rgb, extensions: { KHR_materials_emissive_strength: { emissiveStrength: 1.6 } } } : {}) });
    primitives.push({ attributes, indices, material: materials.length - 1 });
  }
  const json = { asset: { version: "2.0", generator: "tools/palm-glb.mjs" }, extensionsUsed: ["KHR_materials_emissive_strength"], scene: 0, scenes: [{ nodes: [1] }], nodes: [{ mesh: 0, name: "Prop_neonPalm_Body" }, { children: [0], name: "Prop_neonPalm" }], meshes: [{ name: "neonPalm", primitives }], materials, accessors, bufferViews: views, buffers: [{ byteLength: at }] };
  let j = Buffer.from(JSON.stringify(json));
  j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20), bin = Buffer.alloc(8);
  head.write("glTF", 0), head.writeUInt32LE(2, 4), head.writeUInt32LE(28 + j.length + at, 8), head.writeUInt32LE(j.length, 12), head.write("JSON", 16);
  bin.writeUInt32LE(at, 0), bin.write("BIN\0", 4, "latin1");
  return Buffer.concat([head, j, bin, ...chunks]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const b = palmGLB(), same = fs.existsSync(OUT) && fs.readFileSync(OUT).equals(b);
  if (process.argv.includes("--check")) (console.log(same ? "up to date" : "prop-neonPalm.glb is not palm.js's"), process.exit(same ? 0 : 1));
  fs.writeFileSync(OUT, b);
  console.log(`prop-neonPalm.glb: ${(b.length / 1024).toFixed(0)} KB`);
}
