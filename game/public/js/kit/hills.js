// A World Kit world's ground features (catalogue.js GROUNDED): hills you walk and ride over, and flower and grass
// patches, all built with the ground (install.js buildGround). A hill is a smooth bell, `h` high at its middle and level
// with the island at its foot (its radius: half its footprint, times its size), hills together taking the higher; the
// colliders' ground follows it (layout.groundAt), so walking, riding and what's set down on it stand on it. A patch is
// points scattered in its circle (the same ones every time: from its id), planted by the game's own flora and meadow.
//
//   hillsOf(doc) → [{ x, z, r, h }]    heightAt(hills, x, z) → m    hillMesh(hills, colourAt) → Mesh    patchesOf(doc) → { flowers, grass }
import * as THREE from "three";
import { sizeOf } from "./catalogue.js";

export function hillsOf(doc) {
  return doc.objects.filter((o) => o.kind === "nature" && (o.ref === "hill" || o.ref === "bighill")).map((o) => {
    const [w, , h] = sizeOf("nature", o.ref);
    return { x: o.x, z: o.z, r: (w / 2) * (o.s ?? 1), h: h * (o.s ?? 1) };
  });
}
/** The hills' height at (x, z) (0 off them). */
export function heightAt(hills, x, z) {
  let y = 0;
  for (const H of hills) {
    const d = Math.hypot(x - H.x, z - H.z) / H.r;
    if (d < 1) y = Math.max(y, H.h * 0.5 * (1 + Math.cos(Math.PI * d)));
  }
  return y;
}
/** Every hill in one mesh (one draw): rings of the bell, coloured `colourAt(x, z)` (the island's ground) and shaded. */
export function hillMesh(hills, colourAt) {
  const pos = [], col = [], idx = [];
  const c = new THREE.Color(), dark = new THREE.Color("#000000");
  const RINGS = 18, SEG = 48;
  for (const H of hills) {
    const base = pos.length / 3;
    for (let i = 0; i <= RINGS; i++) {
      const d = i / RINGS;
      for (let j = 0; j < SEG; j++) {
        const a = (j / SEG) * Math.PI * 2, x = H.x + Math.cos(a) * d * H.r, z = H.z + Math.sin(a) * d * H.r;
        // (just under the island's top at its foot, so the seam never flickers)
        pos.push(x, heightAt([H], x, z) - (i === RINGS ? 0.05 : 0), z);
        c.set(colourAt(x, z)).lerp(dark, 0.12 * d * d);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < RINGS; i++)
      for (let j = 0; j < SEG; j++) {
        const a = base + i * SEG + j, b = base + i * SEG + ((j + 1) % SEG), e = a + SEG, f = b + SEG;
        idx.push(a, e, b, b, e, f);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  m.name = "kit-hills";
  m.receiveShadow = true;
  return m;
}

const seeded = (s) => {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)), ((h >>>= 0) % 1e6) / 1e6);
};
/**
 * The flower and grass patches' points (flora.js `placed`): flowers by species, grass clumps, denser in the middle; none on
 * a hill (the game's flowers and grass stand at the island's own height).
 */
export function patchesOf(doc, hills = []) {
  const flowers = [], grass = [];
  for (const o of doc.objects) {
    if (o.kind !== "nature") continue;
    const s = o.s ?? 1, rnd = seeded(o.id);
    const at = (r) => {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r;
      return [o.x + Math.cos(a) * d, o.z + Math.sin(a) * d];
    };
    const flat = ([x, z]) => heightAt(hills, x, z) < 0.05;
    if (String(o.ref).startsWith("flowers:"))
      for (let i = 0; i < Math.round(26 * s * s); i++) {
        const p = at(2 * s);
        if (flat(p)) flowers.push({ sp: o.ref.slice(8), x: p[0], z: p[1], ...(o.tint ? { tint: o.tint } : {}) });
      }
    if (o.ref === "grass")
      for (let i = 0; i < Math.round(160 * s * s); i++) {
        const p = at(2.5 * s), r = rnd();
        if (flat(p)) grass.push([p[0], p[1], r]);
      }
  }
  return { flowers, grass };
}
