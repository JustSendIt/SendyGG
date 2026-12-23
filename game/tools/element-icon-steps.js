// playtest.mjs steps that draw the element sets' wardrobe icons (contracts/sendlings/ELEMENTS.md "The element sets"):
// each drawn piece (body, face, eyes, head, both hands, back, feet, pet: js/meta/sendlings/elementgear.js) at gear tier
// 4, as it sits on a Sendling whose own body is drawn into depth only (so the piece's far side hides behind it, as worn),
// framed to fill a 128 px icon on transparent. Returns { "<typeId>": "data:image/png;base64,…" }; write each to
// game/public/img/wardrobe/<typeId>.png, e.g.
//   node game/tools/playtest.mjs --url <origin>/ --script game/tools/element-icon-steps.js > out.json
//   node -e 'for (const [id, u] of Object.entries(require("./out.json").result)) require("fs").writeFileSync(`game/public/img/wardrobe/${id}.png`, Buffer.from(u.split(",")[1], "base64"))'
// then node game/assets-src/wardrobe-manifest.mjs --keep. (The trails' icons are game/tools/trail-icon-steps.js's, the
// wraps' game/tools/wrap-icon.mjs's.)
const THREE = await import("three");
const { createAvatar } = await import("/js/meta/avatar.js");
const { buildElementPiece, fitOf } = await import("/js/meta/sendlings/elementgear.js");
const SLOTS = ["body", "face", "eyes", "head", "handLeft", "hand", "back", "trail", "pet", "wrap", "feet"];
const FIRST = 390; // element e's piece k is wardrobe type FIRST + e * 11 + k (lib/seeds/wardrobe-catalogue.json)
// how each piece is looked at: the turn of the Sendling (0 faces the camera), how high the eye is over the piece, and
// how close (a band round the body is thin for its size: its back half fills the icon)
const VIEW = { body: [Math.PI + 0.5, 0.18, 0.5], face: [-1.15, 0.05, 1, true], eyes: [0.35, 0.1, 1], head: [0.4, 0.45, 1], handLeft: [0.9, 0.2, 1], hand: [-0.9, 0.2, 1], back: [Math.PI + 0.35, 0.25, 0.85], pet: [0.5, 0.15, 1], feet: [0.45, 0.25, 1] };

const S = 256;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setSize(S, S);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight("#f4f6f0", "#3a4136", 1.5));
const key = new THREE.DirectionalLight("#fff4e6", 2.4);
key.position.set(2, 3.5, 4);
scene.add(key);
const av = createAvatar({ shadows: false });
scene.add(av.root);
await av.ready;
fitOf(av); // (measured on its own materials first: the hull is found by them)
// the Sendling itself in depth only: it hides what is behind it and is never seen
const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
av.root.traverse((o) => {
  if (o.isMesh) o.material = depthOnly;
});
const cam = new THREE.PerspectiveCamera(26, 1, 0.01, 50);
const icon = document.createElement("canvas");
icon.width = icon.height = 128;
const g = icon.getContext("2d");
const out = {};
for (let e = 0; e < 6; e++) {
  for (let k = 0; k < SLOTS.length; k++) {
    const slot = SLOTS[k];
    if (slot === "trail" || slot === "wrap") continue;
    const built = buildElementPiece(av, { element: e, slot, tier: 4, style: 0 });
    if (!built) continue;
    av.hangObject("icon", built.attach, built.obj);
    const [turn, lift, near, oneSide] = VIEW[slot];
    av.root.rotation.y = turn;
    av.root.updateMatrixWorld(true);
    renderer.render(scene, cam); // (once first: a swarm places its copies as it is drawn)
    // frame what the piece draws (its parts on the legs too), each copy of a swarm where it is
    const box = new THREE.Box3();
    av.root.traverse((o) => {
      if (!o.isMesh) return;
      let p = o, mine = false;
      while (p) (mine ||= /^hung-icon$|elementFeet_/.test(p.name)), (p = p.parent);
      if (!mine) return;
      if (oneSide && o.getWorldPosition(new THREE.Vector3()).z < 0) return; // (a cheek's marks: the cheek turned to us)
      if (o.isInstancedMesh) {
        o.computeBoundingBox();
        box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
      } else box.expandByObject(o);
    });
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
    const d = (near * size * 0.55) / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    if (near < 1) c.z = box.max.z - 0.05; // (the near side of a band round the body: the part toward the camera)
    cam.position.set(c.x, c.y + lift * size, c.z + d);
    cam.lookAt(c);
    for (let i = 0; i < 3; i++) renderer.render(scene, cam); // (a few frames: the swarms place themselves as drawn)
    g.clearRect(0, 0, 128, 128);
    g.drawImage(renderer.domElement, 0, 0, 128, 128);
    out[FIRST + e * 11 + k] = icon.toDataURL("image/png");
    av.unhang("icon");
  }
}
return out;
