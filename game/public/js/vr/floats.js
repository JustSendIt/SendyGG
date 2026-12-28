// The names over people, what they say, signs and numbers that fly off a hit: on a screen the page pins them over the
// picture; in VR each is a small sheet in the world, right where the page has it seen from your head (SEE.cam), facing you.
import * as THREE from "three";
import { createPainter, paint } from "./paint.js";
import { SEE } from "./see.js";

const PINNED = ".meta-labels > *, .cb-float, .fun-float";
const MAX = 26, K = 2, SIZE = 0.6; // (your view here is far wider than a screen's: a name this much of its size there reads the same)

export function createFloats() {
  const root = new THREE.Group(), painter = createPainter(), live = new Map(), pool = [];
  root.name = "vr-floats";
  const V = new THREE.Vector3(), O = new THREE.Vector3();
  let turn = 0;
  function sheet() {
    const had = pool.pop();
    if (had) return had;
    const c = document.createElement("canvas"), map = new THREE.CanvasTexture(c);
    (map.colorSpace = THREE.SRGBColorSpace), (map.generateMipmaps = false), (map.minFilter = THREE.LinearFilter);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    m.renderOrder = 8800;
    return { c, g: c.getContext("2d"), map, m, sig: "", w: 0, h: 0 };
  }
  function draw(s, el, b) {
    const w = Math.min(512, Math.ceil(b.width) + 12), h = Math.min(320, Math.ceil(b.height) + 12), cw = Math.ceil(w * K), ch = Math.ceil(h * K);
    // (a texture keeps its first size: another size is another texture)
    if (cw !== s.c.width || ch !== s.c.height) (s.c.width = cw), (s.c.height = ch), s.map.dispose();
    paint(s.g, painter.now(el), b.left - 6, b.top - 6, w, h, K);
    (s.w = w), (s.h = h), (s.map.needsUpdate = true);
  }
  return {
    root,
    get count() {
      return live.size;
    },
    /** Each frame, after the page has placed them. */
    update() {
      const cam = SEE.cam, seen = new Set();
      if (cam) {
        const W = innerWidth, H = innerHeight, tan = Math.tan((cam.fov * Math.PI) / 360) * 2;
        let n = 0, drawn = 0;
        turn++;
        cam.getWorldPosition(O);
        for (const el of document.querySelectorAll(PINNED)) {
          if (el.hidden || el.style.visibility === "hidden" || el.style.opacity === "0" || n >= MAX) continue;
          const b = el.getBoundingClientRect();
          if (b.width < 2 || b.height < 2 || b.right < 0 || b.left > W || b.bottom < 0 || b.top > H) continue;
          n++;
          seen.add(el);
          let s = live.get(el);
          if (!s) live.set(el, (s = sheet())), root.add(s.m), (s.sig = "");
          // (drawn again only when it says something else, three at most a frame)
          const sig = `${el.className}|${el.textContent}|${b.width | 0}x${b.height | 0}`;
          if (sig !== s.sig && drawn < 3) drawn++, (s.sig = sig), draw(s, el, b);
          s.m.visible = s.sig !== "";
          const far = Math.max(1.2, Math.min(60, el._far ?? 7)), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
          V.set((x / W) * 2 - 1, 1 - (y / H) * 2, 0.5).unproject(cam).sub(O).normalize();
          s.m.position.copy(O).addScaledVector(V, far);
          s.m.quaternion.copy(cam.quaternion);
          const px = (tan * far * SIZE) / H;
          s.m.scale.set(s.w * px, s.h * px, 1);
          s.m.material.opacity = Math.min(1, parseFloat(el.style.opacity || "1") || 1);
        }
      }
      for (const [el, s] of live) if (!seen.has(el)) live.delete(el), s.m.removeFromParent(), pool.push(s);
    },
    dispose() {
      for (const s of [...live.values(), ...pool]) s.m.removeFromParent(), s.map.dispose(), s.m.geometry.dispose(), s.m.material.dispose();
      live.clear();
      pool.length = 0;
    },
  };
}
