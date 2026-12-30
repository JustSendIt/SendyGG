// Where you stand in VR on a page with no 3D of its own (the launch pad, a party's lobby): a round deck under a green
// evening sky, with the page in front of you. And while the place you asked for loads or is made ready, that very place in
// its stead, as a film all round you (surround.js). Small on purpose, and made before you press Enter VR (session.js):
// it's the first thing a headset shows, at once.
import * as THREE from "three";
import { LIGHT } from "./draw.js";
import { createSurround } from "./surround.js";

/**
 * renderer: the page's own 3D, if it can lend it (then a headset never has to change from one to another). bare: a film
 * is on its way, so without the deck for now: one shader, and the headset has its picture as soon as that's in. say: as surround.js.
 */
export function createLobby(renderer = null, { bare = false, say } = {}) {
  const own = !renderer;
  if (own) {
    const canvas = document.createElement("canvas");
    // (asked for a headset from the start: on a computer with two graphics chips that's the only way it's never made twice)
    const context = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: true, stencil: false, powerPreference: "high-performance", xrCompatible: true });
    renderer = new THREE.WebGLRenderer({ canvas, context: context ?? undefined, antialias: false, stencil: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.info.autoReset = false;
  }
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(90, 1, 0.1, 400), film = createSurround({ before: LIGHT, say });
  scene.background = new THREE.Color(LIGHT);
  scene.add(film.mesh);
  scene.add(new THREE.HemisphereLight("#e6f7df", "#1c3a27", 1.8));
  const key = new THREE.DirectionalLight("#ffffff", 1.6);
  key.position.set(3, 8, 4);
  scene.add(key);
  // a sign at the deck's edge says how far the place is that's made ready
  const words = document.createElement("canvas"), ink = words.getContext("2d");
  (words.width = 1024), (words.height = 160);
  const said = new THREE.CanvasTexture(words), sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.25), new THREE.MeshBasicMaterial({ map: said, transparent: true, depthWrite: false }));
  said.colorSpace = THREE.SRGBColorSpace;
  sign.position.set(0, 0.3, -2.05), (sign.rotation.x = -0.5), (sign.visible = false);
  let was = -1;
  const write = (k) => {
    if (k === was) return;
    was = k;
    ink.clearRect(0, 0, 1024, 160);
    (ink.font = '54px "Luckiest Guy", system-ui, sans-serif'), (ink.textAlign = "center"), (ink.fillStyle = "#ffffff");
    (ink.shadowColor = "#04100a"), (ink.shadowBlur = 14); // (it's read against any place)
    ink.fillText(`Getting this place ready · ${k}%`, 512, 68);
    (ink.fillStyle = "#0c2c1b"), ink.fillRect(212, 100, 600, 22);
    ink.shadowBlur = 0;
    (ink.fillStyle = "#c6f000"), ink.fillRect(212, 100, 6 * k, 22);
    said.needsUpdate = true;
  };
  write(0);
  scene.add(sign);
  let deck = null;
  const build = () => scene.add((deck = createDeck(renderer)).root);
  if (!bare) build();
  return {
    renderer,
    scene,
    camera,
    canvas: renderer.domElement,
    room: true,
    own,
    look: null,
    madeReady: false, // (its shaders are in: session.js warm())
    film,
    /** far: how far the place you wait for is, 0 … 1 (null: you wait for none, or the page itself says it). head: yours, in the room. */
    update(dt, far = null, head = film.spot) {
      film.update(dt, head);
      if ((sign.visible = far != null)) write(Math.round(far * 100));
      if (!deck && film.none) build();
      deck?.update(dt, !film.up, far != null);
    },
    dispose() {
      film.dispose(), deck?.dispose();
      said.dispose(), sign.geometry.dispose(), sign.material.dispose();
      if (!own) return;
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}

/** The deck itself, its sky and its stars. */
function createDeck(renderer) {
  const root = new THREE.Group();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir); float y = clamp(d.y, -0.3, 1.0);
          vec3 c = mix(vec3(0.030, 0.205, 0.095), vec3(0.010, 0.052, 0.070), smoothstep(-0.05, 0.8, y));
          c += vec3(0.30, 0.42, 0.0) * exp(-abs(y) * 8.0) * 0.6;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  root.add(sky);
  // the stars: each a point of three pixels, brighter overhead
  const N = 900, p = new Float32Array(N * 3), c = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = i * 2.39996, y = 0.04 + 0.96 * ((i * 0.61803) % 1), r = Math.sqrt(1 - y * y), k = 0.35 + 0.65 * ((i * 0.7548) % 1);
    p.set([Math.cos(a) * r * 280, y * 280, Math.sin(a) * r * 280], i * 3), c.set([k, k, k * 0.92], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3)), g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 3 / renderer.getPixelRatio(), vertexColors: true, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
  root.add(stars);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.75, 0.16, 72), new THREE.MeshStandardMaterial({ color: "#2a6b45", roughness: 0.55, metalness: 0.1 }));
  floor.position.y = -0.08;
  root.add(floor);
  const lime = new THREE.MeshBasicMaterial({ color: "#c6f000" }), ring = (r, thick, arc = Math.PI * 2) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, thick, 10, 96, arc).rotateX(Math.PI / 2), lime);
    m.position.y = 0.006;
    root.add(m);
    return m;
  };
  // (the last one runs round your feet while a place is made ready)
  const rings = [ring(2.6, 0.022), ring(1.15, 0.008), ring(1.15, 0.03, 1.1)], busy = rings[2];
  busy.visible = false;
  return {
    root,
    update(dt, there, waits) {
      root.visible = there;
      stars.rotation.y += dt * 0.004;
      if ((busy.visible = waits)) busy.rotation.y -= dt * 3.2;
    },
    dispose() {
      for (const o of [sky, stars, floor, ...rings]) o.geometry.dispose(), o.material.dispose();
    },
  };
}
