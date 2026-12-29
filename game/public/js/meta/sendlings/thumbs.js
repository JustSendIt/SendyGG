// Small 3D pictures of Sendlings (an opened Toy Box's ten choices): one offscreen renderer draws each look on the
// Sendling model and copies it into a 2D canvas of its own, so ten previews cost one WebGL context, not ten.
//
//   const th = createThumbs();  const canvas = await th.snap({ tint, eyeShape, eyeColour });  th.dispose();
import * as THREE from "three";
import { createAvatar } from "../avatar.js";
import { dressAvatar } from "./dress.js";
import { ratio } from "../../crisp.js";

export function createThumbs({ w = 132, h = 156 } = {}) {
  const dpr = ratio();
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
  } catch {
    return { snap: async () => null, dispose() {} };
  }
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(28, w / h, 0.1, 30);
  cam.position.set(0.9, 1.45, 5.4);
  cam.lookAt(0, 0.98, 0);
  scene.add(new THREE.HemisphereLight("#e6deff", "#3a1a4c", 1.25));
  const key = new THREE.DirectionalLight("#fff0dd", 2.3);
  key.position.set(2.5, 4, 3.5);
  const rim = new THREE.DirectionalLight("#c6f000", 1.3);
  rim.position.set(-3, 2.5, -2.5);
  scene.add(key, rim);
  let queue = Promise.resolve();

  /** A 2D canvas (w × h CSS px) of the look, or null if it couldn't be drawn. One at a time, in order. */
  function snap(look) {
    const job = queue.then(async () => {
      if (!renderer) return null;
      const av = createAvatar({ shadows: false });
      av.setBlob(false);
      av.root.rotation.y = 0.32;
      scene.add(av.root);
      try {
        await av.ready;
        await dressAvatar(av, { sendling: { id: 1, name: "", level: 1, worn: [], ...look } }, {});
        av.update(0.016, 0.5);
        renderer.render(scene, cam);
        const c = document.createElement("canvas");
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        c.getContext("2d").drawImage(renderer.domElement, 0, 0);
        return c;
      } catch {
        return null;
      } finally {
        scene.remove(av.root);
      }
    });
    queue = job.catch(() => null);
    return job;
  }

  return {
    snap,
    dispose() {
      queue.then(() => {
        renderer?.dispose();
        renderer?.forceContextLoss?.();
        renderer = null;
      });
    },
  };
}
