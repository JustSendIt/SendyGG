// The editor palette's pictures (editor.js): each piece as it really looks, in this world's colours, drawn once into a
// small square by the game's own renderer (a render target, three-quarters from above) and kept: in memory for this
// visit, and in the browser's Cache Storage for a week, so the next time the palette opens they're there at once. One
// is drawn a frame, as the palette asks for them.
//
//   const thumbs = createThumbs({ renderer, model: (kind, ref) => Promise<Object3D>, free: (kind, obj) => …, key: "theme…" });
//   img.src = await thumbs.url(kind, ref)   (null if it couldn't be drawn)
import * as THREE from "three";

const SIZE = 160;
const STORE = "kit-thumbs-2"; // (a new name when the drawing changes: the old pictures are left behind)
const KEEP = 7 * 24 * 3600 * 1000; // ms a stored picture is good for (pieces change now and then)
const VIEW = new THREE.Vector3(1, 0.85, 1.5).normalize(); // from the front-right, above
const FOV = 30;

const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

export function createThumbs({ renderer, model, free = () => {}, key = "" }) {
  const mem = new Map(); // "kind.ref" → Promise<url | null>
  const rt = new THREE.WebGLRenderTarget(SIZE, SIZE);
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#ffffff", "#3a4150", 1.5));
  const sun = new THREE.DirectionalLight("#ffffff", 2.2);
  sun.position.set(4, 7, 5);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(FOV, 1, 0.1, 5000);
  const px = new Uint8Array(SIZE * SIZE * 4);
  const cv = document.createElement("canvas");
  cv.width = cv.height = SIZE;
  const cx = cv.getContext("2d");
  const img = cx.createImageData(SIZE, SIZE);
  const store = (async () => {
    try {
      return await caches.open(STORE);
    } catch {
      return null; // (no Cache Storage here: memory only)
    }
  })();
  let queue = Promise.resolve();
  const box = new THREE.Box3(), one = new THREE.Box3(), sphere = new THREE.Sphere(), keep = new THREE.Color();

  async function draw(kind, ref) {
    const m = await model(kind, ref);
    if (!m) return null;
    // (framed on what's solid: a glow, a shadow or a light's see-through sheet would make the piece a speck)
    box.makeEmpty();
    m.updateMatrixWorld(true);
    m.traverse((o) => {
      if (!o.isMesh || !o.visible || [o.material].flat().some((x) => x?.transparent || x?.blending === THREE.AdditiveBlending)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(one.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    });
    if (box.isEmpty()) box.setFromObject(m);
    if (box.isEmpty()) return null;
    box.getBoundingSphere(sphere);
    const d = (sphere.radius / Math.sin(((FOV / 2) * Math.PI) / 180)) * 1.02;
    cam.position.copy(sphere.center).addScaledVector(VIEW, d);
    cam.near = d / 50;
    cam.far = d * 3;
    cam.lookAt(sphere.center);
    cam.updateProjectionMatrix();
    scene.add(m);
    const prev = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    renderer.getClearColor(keep);
    try {
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, px);
    } finally {
      renderer.setRenderTarget(prev);
      renderer.setClearColor(keep, alpha);
      scene.remove(m);
      free(kind, m); // (a piece built for this picture alone lets its geometry go)
    }
    // (the render target's rows run bottom up)
    for (let y = 0; y < SIZE; y++) img.data.set(px.subarray((SIZE - 1 - y) * SIZE * 4, (SIZE - y) * SIZE * 4), y * SIZE * 4);
    cx.putImageData(img, 0, 0);
    return new Promise((r) => cv.toBlob(r, "image/webp", 0.86));
  }

  /** A picture of (kind, ref): from memory, from the store, or drawn now (in turn, one a frame). */
  function url(kind, ref) {
    const id = `${kind}.${ref}`;
    if (mem.has(id)) return mem.get(id);
    const p = (async () => {
      const s = await store;
      const req = `/kit-thumbs/${encodeURIComponent(`${id}.${key}`)}.webp`;
      const hit = await s?.match(req).catch(() => null);
      let blob = hit && Date.now() - Number(hit.headers.get("x-made") ?? 0) < KEEP ? await hit.blob().catch(() => null) : null;
      if (!blob) {
        const mine = queue.then(frame).then(() => draw(kind, ref)).catch(() => null);
        queue = mine;
        blob = await mine;
        if (blob) s?.put(req, new Response(blob, { headers: { "content-type": "image/webp", "x-made": String(Date.now()) } })).catch(() => {});
      }
      return blob ? URL.createObjectURL(blob) : null;
    })();
    mem.set(id, p);
    return p;
  }

  return {
    url,
    dispose() {
      rt.dispose();
      for (const p of mem.values()) p.then((u) => u && URL.revokeObjectURL(u));
      mem.clear();
    },
  };
}
