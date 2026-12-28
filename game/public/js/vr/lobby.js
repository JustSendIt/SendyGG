// Where you stand in VR on a page with no 3D of its own (the launch pad, a party's lobby): a round deck under a calm
// night sky, with the page in front of you. Small on purpose: it's there while you pick where to go.
import * as THREE from "three";

export function createLobby() {
  const canvas = document.createElement("canvas"), renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(90, 1, 0.1, 400);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir); float y = clamp(d.y, -0.3, 1.0);
          vec3 c = mix(vec3(0.016, 0.085, 0.045), vec3(0.003, 0.012, 0.014), smoothstep(-0.05, 0.75, y));
          c += vec3(0.10, 0.16, 0.0) * exp(-abs(y) * 9.0) * 0.55;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(sky);
  // the stars: each a point, brighter overhead
  const N = 900, p = new Float32Array(N * 3), c = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = i * 2.39996, y = 0.04 + 0.96 * ((i * 0.61803) % 1), r = Math.sqrt(1 - y * y), k = 0.35 + 0.65 * ((i * 0.7548) % 1);
    p.set([Math.cos(a) * r * 280, y * 280, Math.sin(a) * r * 280], i * 3), c.set([k, k, k * 0.92], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3)), g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, vertexColors: true, sizeAttenuation: true, transparent: true, depthWrite: false, fog: false }));
  scene.add(stars);
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.75, 0.16, 72), new THREE.MeshStandardMaterial({ color: "#12331f", roughness: 0.55, metalness: 0.2 }));
  deck.position.y = -0.08;
  scene.add(deck);
  const lime = new THREE.MeshBasicMaterial({ color: "#c6f000" }), rings = [2.6, 1.15].map((r, i) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, i ? 0.008 : 0.022, 10, 96).rotateX(Math.PI / 2), lime);
    m.position.y = 0.006;
    scene.add(m);
    return m;
  });
  scene.add(new THREE.HemisphereLight("#dff5d8", "#0a1a10", 1.4));
  const key = new THREE.DirectionalLight("#ffffff", 1.6);
  key.position.set(3, 8, 4);
  scene.add(key);
  return {
    renderer,
    scene,
    camera,
    canvas,
    look: null,
    update(dt) {
      stars.rotation.y += dt * 0.004;
    },
    dispose() {
      for (const o of [sky, stars, deck, ...rings]) o.geometry.dispose(), o.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}
