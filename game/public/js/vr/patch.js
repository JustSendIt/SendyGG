// A piece of the page as a small flat picture in the room: what's in one box of it, painted on a canvas of its own
// (paint.js). The hologram, the signs, the names over people are all made of these; each lies in the rig's own space, so a
// hand's ray finds the page's pixel on it, and a pixel its place in the room.
import * as THREE from "three";
import { paint } from "./paint.js";

const QUAD = new THREE.PlaneGeometry(1, 1), MOST = 1000; // px: no piece is painted bigger than that
const V = new THREE.Vector3(), W = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Matrix4();

/** order: what's drawn over what; k: canvas pixels to one of the page's. */
export function createPatch(order, k = 2) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), map = new THREE.CanvasTexture(c);
  (map.colorSpace = THREE.SRGBColorSpace), (map.generateMipmaps = false), (map.minFilter = THREE.LinearFilter), (map.anisotropy = 4);
  const mesh = new THREE.Mesh(QUAD, new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  (mesh.renderOrder = order), (mesh.visible = false);
  return {
    mesh,
    box: { x: 0, y: 0, w: 0, h: 0 }, // which part of the page it is: px
    sum: 0, // (one number for what's on it: paint.js sum)
    /** Paints that box of the page anew. */
    show(ops, b) {
      const w = Math.max(1, Math.min(MOST, Math.ceil(b.w))), h = Math.max(1, Math.min(MOST, Math.ceil(b.h))), cw = Math.ceil(w * k), ch = Math.ceil(h * k);
      // (a texture keeps its first size: another size is another texture)
      if (c.width !== cw || c.height !== ch) (c.width = cw), (c.height = ch), map.dispose();
      paint(g, ops, b.x, b.y, w, h, k);
      (this.box = { x: b.x, y: b.y, w, h }), (map.needsUpdate = true);
    },
    /** Its size in the room: s meters to a pixel. */
    size(s) {
      mesh.scale.set(this.box.w * s, this.box.h * s, 1);
    },
    dispose() {
      mesh.removeFromParent(), map.dispose(), mesh.material.dispose();
    },
  };
}

/**
 * Where a hand is on a flat thing: its ray (o, d: a unit long) and its fingertip, all in the space the thing lies in.
 * → { u, v: 0 … 1 across it and down, far: m along the ray, deep: m the tip is in front of it (behind: less than 0), by:
 * "ray" or "tip" }, or null. The tip counts from 3 cm in front of it to 6 cm through, or 16 once it has pressed (through).
 */
export function meet(mesh, { aim: { o, d }, tip = null, through = false }, out = {}) {
  mesh.updateMatrix(), M.copy(mesh.matrix).invert();
  if (tip) {
    V.copy(tip).applyMatrix4(M);
    const deep = W.copy(tip).sub(mesh.position).dot(N.set(0, 0, 1).applyQuaternion(mesh.quaternion));
    if (Math.abs(V.x) <= 0.5 && Math.abs(V.y) <= 0.5 && deep < 0.03 && deep > (through ? -0.16 : -0.06)) return Object.assign(out, { u: V.x + 0.5, v: 0.5 - V.y, far: 0, deep, by: "tip" });
  }
  // (the ray by two of its points: how far along it is stays in meters, however the thing is stretched)
  V.copy(o).applyMatrix4(M), W.copy(o).add(d).applyMatrix4(M).sub(V);
  if (V.z <= 0 || W.z >= -1e-6) return null; // (from behind, or alongside)
  const t = -V.z / W.z, x = V.x + W.x * t, y = V.y + W.y * t;
  return Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5 ? Object.assign(out, { u: x + 0.5, v: 0.5 - y, far: t, deep: 1, by: "ray" }) : null;
}
/** The way back: a pixel of the page on its patch, `lift` m in front of it. */
export const spot = (p, x, y, lift, out) => out.set((x - p.box.x) / (p.box.w || 1) - 0.5, 0.5 - (y - p.box.y) / (p.box.h || 1), 0).multiply(p.mesh.scale).add(V.set(0, 0, lift)).applyQuaternion(p.mesh.quaternion).add(p.mesh.position);
