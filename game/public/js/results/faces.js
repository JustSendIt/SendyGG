// Each player's Sendling face for the results screen: their own Sendling in its outfit (sendlings/dress.js, as the
// ready rooms draw it), from the shoulders up, rendered once to a small picture and kept for the page (by its look);
// someone with no Sendling stands in their row's colour. One small renderer for all of them, made on the first face and
// let go of when the queue is empty; no WebGL (or a face that fails) leaves the round initial that shows first.
//
//   box = faceBox({ name, look, color })   (an element: the initial now, the picture when it's ready)
import * as THREE from "three";
import { h } from "../ui.js";
import { createAvatar } from "../meta/avatar.js";
import { dressAvatar } from "../meta/sendlings/dress.js";

const SIZE = 128;
const cache = new Map(); // look key → Promise<dataURL | null>
let R = null, idle = null;

function renderer() {
  if (R) return R;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
  gl.setPixelRatio(1);
  gl.setSize(SIZE, SIZE, false);
  gl.toneMapping = THREE.NeutralToneMapping;
  gl.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#e6deff", "#2a1a3c", 1.4));
  const key = new THREE.DirectionalLight("#fff0dd", 2.4);
  key.position.set(1.5, 3, 4);
  scene.add(key);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
  cam.position.set(0, 1.0, 3.1);
  cam.lookAt(0, 0.82, 0);
  R = { gl, scene, cam, canvas };
  return R;
}
function letGo() {
  clearTimeout(idle);
  idle = setTimeout(() => {
    R?.gl.dispose();
    R?.gl.forceContextLoss?.();
    R = null;
  }, 4000);
}

/** The picture of a look ({ sendling } or { colors }): a data URL, or null when it can't be drawn. */
export function facePicture(look) {
  const key = JSON.stringify(look ?? null);
  if (!cache.has(key))
    cache.set(
      key,
      (async () => {
        try {
          const { gl, scene, cam, canvas } = renderer();
          const av = createAvatar({ height: 1.25, shadows: false });
          av.setBlob?.(false);
          await av.ready;
          await dressAvatar(av, { sendling: look?.sendling ?? null, colors: look?.colors ?? null }, {});
          av.root.rotation.y = 0.25;
          scene.add(av.root);
          gl.render(scene, cam);
          const url = canvas.toDataURL("image/png");
          scene.remove(av.root);
          av.root.traverse((o) => o.geometry?.dispose?.());
          letGo();
          return url;
        } catch {
          return null;
        }
      })(),
    );
  return cache.get(key);
}

/** A round face for a row: its initial at once (in its colour), the Sendling's picture over it when ready. */
export function faceBox({ name = "?", look = null, color = "#9ee81f" } = {}) {
  const letter = String(name).replace(/^@/, "").slice(0, 1).toUpperCase() || "?";
  const box = h("span.rs-face", { "aria-hidden": "true", style: { "--face": color } }, letter);
  if (typeof document !== "undefined" && (look?.sendling || look?.colors))
    facePicture(look).then((url) => url && box.append(h("img", { src: url, alt: "", decoding: "async", draggable: "false" })));
  return box;
}
