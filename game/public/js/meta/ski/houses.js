// The ski lodges and gear huts (ski/scene.js stands them on the plazas): their shapes outside, and the room inside each
// that rooms-in.js's house() furnishes (rooms-lodge.js). The owner, 2026-12-11: "make sure all buildings have interiors
// that are similar in branding and style to the rest of the interiors": before, both were solid, with E at the door.
//   lodgeFit({ W, D, H }), HUT_FIT   the numbers both halves share: { body, H, room, h, way, dh, floor } in the house's
//                                    own metres (x across, z to its front, y up from the snow), as house() takes them
//   lodgeShell(mats, { W, D, H }), hutShell(mats)   the model (a Group), its doorway open through its front
//   createDoors(group)               every house's two leaves (one instanced mesh): add(house) → { set(k) }, 0 shut, 1 open
// A house stands flush with the snow (FLOOR over it: never a step up: meta/test/floors.test.mjs's rule for every
// building), its floor inside and its terrace out front alike.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const FLOOR = 0.05; // m: a house's floor over the snow
const SLAB = 0.5; // m: how thick a lodge's roof is
export const DOOR = { w: 2.9, h: 2.75, leaf: 1.5, slide: 1.46 };
const DEEP = 12.4; // m: a lodge's room at most this deep (its fire still big from the door)
export const HUT = { W: 8, D: 6.6, H: 3.6 };

/** The biggest room that stands under a lodge's two slopes: h tall, its ceiling's edges a hand clear of the roof. */
export function lodgeFit({ W, D, H }) {
  const h = Math.min(4.2, H * 0.34), under = SLAB / 2 / Math.cos(Math.atan2(H, W / 2));
  const half = Math.floor((W / 2) * (1 - (h + under + 0.2) / H) * 10) / 10, z1 = D / 2 + 0.6, front = D / 2 + 0.1;
  return { floor: FLOOR, body: [-W / 2, W / 2, -D / 2 - 0.5, z1], H, room: [-half, half, Math.max(-D / 2, front - DEEP), front], h, way: [-DOOR.w / 2, DOOR.w / 2], dh: DOOR.h, doorZ: D / 2 + 0.78 };
}
export const HUT_FIT = { floor: FLOOR, body: [-HUT.W / 2, HUT.W / 2, -HUT.D / 2, HUT.D / 2], H: HUT.H, room: [-HUT.W / 2 + 0.35, HUT.W / 2 - 0.35, -HUT.D / 2 + 0.35, HUT.D / 2 - 0.45], h: 3.2, way: [-DOOR.w / 2, DOOR.w / 2], dh: DOOR.h, doorZ: HUT.D / 2 + 0.14 };

const box = (m, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
};
/** The frame round a doorway: two posts and a head, standing out from the front at z. */
const frame = (g, m, z) => {
  g.add(box(m.wood, DOOR.w + 0.8, 0.3, 0.45, 0, FLOOR + DOOR.h + 0.15, z));
  for (const s of [-1, 1]) g.add(box(m.wood, 0.3, DOOR.h, 0.45, s * (DOOR.w / 2 + 0.2), FLOOR + DOOR.h / 2, z));
};

/**
 * A lodge: an A-frame of timber and glass (W wide, D deep, H to the ridge), its roof under snow, a doorway in the middle
 * of its glass front under a timber frame, a terrace level with the snow and its rail (open in the middle, to walk in),
 * ski racks either side of the doors, a course of stone under the glass, a chimney.
 * m: { wood, white, dark, lime, glass, stone, skis: [5] } (materials shared by every house).
 */
export function lodgeShell(m, { W, D, H }) {
  const g = new THREE.Group(), zf = D / 2 + 0.6;
  g.add(box(m.stone, W + 1, 0.4, D + 1, 0, FLOOR - 0.2, 0)); // its footing, flush with the snow
  // the roof: two slopes up to the ridge (each side's rises toward the middle), snow on them
  const pitch = Math.atan2(H, W / 2), slant = Math.hypot(H, W / 2), roofY = (x) => FLOOR + H * (1 - Math.abs(x) / (W / 2));
  for (const s of [-1, 1]) {
    g.add(box(m.wood, slant, SLAB, D + 3, (s * W) / 4, FLOOR + H / 2, 0, 0, 0, -s * pitch));
    g.add(box(m.white, slant, 0.35, D + 3.2, (s * W) / 4 + s * 0.42 * Math.sin(pitch), FLOOR + H / 2 + 0.42 * Math.cos(pitch), 0, 0, 0, -s * pitch));
  }
  // the gables: glass at the front round the doorway, timber at the back
  const half = W / 2 - 0.8, top = H - 1, dw = DOOR.w / 2, V = (x, y) => new THREE.Vector2(x, y);
  const front = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([V(-half, 0), V(-dw, 0), V(-dw, DOOR.h), V(dw, DOOR.h), V(dw, 0), V(half, 0), V(0, top)])), m.glass);
  front.position.set(0, FLOOR, zf);
  const back = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([V(-half, 0), V(half, 0), V(0, top)])), m.wood);
  back.position.set(0, FLOOR, -D / 2 - 0.4);
  back.rotation.y = Math.PI;
  g.add(front, back);
  const mull = W * 0.18;
  for (const x of [-mull, mull]) g.add(box(m.wood, 0.25, H - 2, 0.3, x, FLOOR + (H - 2) / 2 - Math.abs(x) * 0.9, zf + 0.1));
  g.add(box(m.wood, 2 * half * (1 - 4 / top), 0.25, 0.3, 0, FLOOR + 4, zf + 0.1)); // (the glass's width at that height)
  for (const s of [-1, 1]) g.add(box(m.stone, half - dw - 0.75, 0.55, 0.3, s * (dw + 0.35 + (half - dw - 0.75) / 2), FLOOR + 0.27, zf + 0.05));
  frame(g, m, zf + 0.15);
  g.add(box(m.lime, DOOR.w + 0.4, 0.06, 0.06, 0, FLOOR + DOOR.h + 0.15, zf + 0.4)); // (a lit line on the door's head)
  // the terrace and its rail, the chimney, the ski racks
  g.add(box(m.wood, W + 4, 0.3, 6, 0, FLOOR - 0.15, D / 2 + 3.6));
  const open = 3.2;
  for (const s of [-1, 1]) {
    const len = W / 2 + 2 - open, n = Math.max(2, Math.round(len / 2.2));
    g.add(box(m.wood, len, 0.12, 0.12, s * (open + len / 2), FLOOR + 1, D / 2 + 6.5));
    for (let i = 0; i <= n; i++) g.add(box(m.wood, 0.12, 1, 0.12, s * (open + (i * len) / n), FLOOR + 0.5, D / 2 + 6.5));
  }
  g.add(box(m.stone, 1.6, 5, 1.6, W / 4 - 1, roofY(W / 4 - 1) + 1.2, -D / 4)); // the chimney, out of the roof
  for (const x of [-(W / 2 - 2), W / 2 - 2]) {
    g.add(box(m.dark, 3.4, 0.12, 0.3, x, FLOOR + 0.7, D / 2 + 1.1));
    for (let i = 0; i < 5; i++) g.add(box(m.skis[i], 0.12, 1.7, 0.05, x - 1.3 + i * 0.65, FLOOR + 0.9, D / 2 + 1, 0, 0.15));
  }
  return g;
}

/** A gear hut: timber walls and corner posts under a slab of snow, a window either side of the doorway, a lit lime line
 *  along its eaves, a mat of boards at the door. */
export function hutShell(m) {
  const g = new THREE.Group(), { W, D, H } = HUT, t = 0.25, zf = D / 2, side = (W - DOOR.w) / 2;
  g.add(box(m.stone, W + 0.5, 0.4, D + 0.5, 0, FLOOR - 0.2, 0));
  for (const s of [-1, 1]) {
    g.add(box(m.wood, t, H, D, s * (W / 2 - t / 2), FLOOR + H / 2, 0));
    const x = s * (DOOR.w / 2 + side / 2);
    g.add(box(m.wood, side, H, t, x, FLOOR + H / 2, zf - t / 2), box(m.glass, side - 0.9, 1.2, 0.06, x + s * 0.1, FLOOR + 1.75, zf + 0.02));
    for (const dy of [-0.66, 0.66]) g.add(box(m.white, side - 0.7, 0.1, 0.14, x + s * 0.1, FLOOR + 1.75 + dy, zf + 0.03));
    for (const z of [-1, 1]) g.add(box(m.dark, 0.34, H, 0.34, s * (W / 2 - 0.06), FLOOR + H / 2, z * (D / 2 - 0.06)));
  }
  g.add(box(m.wood, W, H, t, 0, FLOOR + H / 2, -zf + t / 2), box(m.wood, DOOR.w, H - DOOR.h, t, 0, FLOOR + DOOR.h + (H - DOOR.h) / 2, zf - t / 2));
  frame(g, m, zf + 0.1);
  g.add(box(m.dark, W + 1.1, 0.2, D + 1.3, 0, FLOOR + H + 0.1, 0.1), box(m.white, W + 1.3, 0.4, D + 1.5, 0, FLOOR + H + 0.4, 0.1), box(m.lime, W + 1, 0.1, 0.08, 0, FLOOR + H + 0.08, zf + 0.8));
  g.add(box(m.wood, 4.2, 0.2, 1.6, 0, FLOOR - 0.1, zf + 0.8));
  return g;
}

/** Every house's sliding doors, in one instanced mesh (two leaves a house, `max` houses): timber planks, a pane of warm
 *  glass, a lime handle. They slide apart behind the frame's posts. */
export function createDoors(group, max) {
  const tint = (geo, hex) => {
    const n = geo.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
    return geo;
  };
  const b = (w, h, d, x, y, z, hex) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
  // (a leaf, its handle on its +x edge; the other is it turned round: the same both faces)
  const L = DOOR.leaf, h = DOOR.h, parts = [b(L, h, 0.1, 0, h / 2, 0, "#4a3426")];
  for (let i = 0; i < 4; i++) parts.push(b(L / 4 - 0.03, h - 0.1, 0.12, -L / 2 + (L / 4) * (i + 0.5), h / 2, 0, i % 2 ? "#6b4c36" : "#775640"));
  parts.push(b(0.8, 0.9, 0.14, -0.05, h * 0.66, 0, "#ffe2a6"), b(0.06, 0.9, 0.16, -0.05, h * 0.66, 0, "#f4f6f0"), b(0.8, 0.06, 0.16, -0.05, h * 0.66, 0, "#f4f6f0"), b(0.07, 0.6, 0.22, L / 2 - 0.14, 1.15, 0, "#c6f000"));
  const mesh = new THREE.InstancedMesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), max * 2);
  mesh.name = "ski-house-doors";
  mesh.count = 0;
  mesh.castShadow = true;
  group.add(mesh);
  const m = new THREE.Matrix4(), o = new THREE.Object3D();
  return {
    mesh,
    add({ x, y, z, ry, doorZ }) {
      const i0 = mesh.count, c = Math.cos(ry), s = Math.sin(ry);
      mesh.count += 2;
      const set = (k) => {
        for (const [j, sx] of [[0, -1], [1, 1]]) {
          const lx = sx * (L / 2 + 0.01 + DOOR.slide * k);
          o.position.set(x + lx * c + doorZ * s, y + FLOOR, z - lx * s + doorZ * c);
          o.rotation.y = ry + (sx > 0 ? Math.PI : 0);
          o.updateMatrix();
          mesh.setMatrixAt(i0 + j, m.copy(o.matrix));
        }
        mesh.instanceMatrix.needsUpdate = true;
      };
      set(0);
      mesh.computeBoundingSphere();
      return { set };
    },
  };
}
