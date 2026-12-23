// A piece seen through while you work on it (editor.js, overview.js): its own materials, copied for it alone and made
// see-through (69% by default), so the real piece still shows; red over the top where it can't go; and its own
// materials back when you're done. The copies keep a material's shader changes (castle.js's masonry), so they look the
// same, and share its program but for the see-through switch (warm one up with the renderer's compileAsync first).
//
//   fade(obj, 0.69)    see-through          red(obj, true)   tinted red (a faded obj only)          unfade(obj)
import * as THREE from "three";

export const FOCUS = 0.69;
const RED = new THREE.Color("#ff4d4d");

function copyOf(m, opacity) {
  const c = m.clone();
  c.onBeforeCompile = m.onBeforeCompile;
  if (m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) c.customProgramCacheKey = m.customProgramCacheKey;
  c.transparent = true;
  c.opacity = opacity * (m.transparent ? m.opacity : 1);
  c.userData.base = c.color ? c.color.clone() : null;
  return c;
}

/** Everything in `obj` drawn see-through at `opacity` (again: just the new opacity). */
export function fade(obj, opacity = FOCUS) {
  obj.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (o.userData.own0 === undefined) {
      o.userData.own0 = o.material;
      o.material = Array.isArray(o.material) ? o.material.map((m) => copyOf(m, opacity)) : copyOf(o.material, opacity);
    } else for (const m of [o.material].flat()) m.opacity = opacity;
  });
  return obj;
}

/** A faded `obj` tinted red (where it can't go), or its own colours again. */
export function red(obj, on) {
  obj.traverse((o) => {
    if (!o.isMesh || o.userData.own0 === undefined) return;
    for (const m of [o.material].flat()) if (m.color && m.userData.base) m.color.copy(on ? RED : m.userData.base);
  });
  return obj;
}

/** `obj` with its own materials again (the copies let go). */
export function unfade(obj) {
  obj.traverse((o) => {
    if (o.userData.own0 === undefined) return;
    for (const m of [o.material].flat()) m.dispose();
    o.material = o.userData.own0;
    delete o.userData.own0;
  });
  return obj;
}
