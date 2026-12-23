// playtest.mjs steps that photograph Vehicle wraps (js/meta/wrap.js) on the game's own Send Mountain Bike and Sky
// Circuit car models, in a daylight studio drawn over the world page: each WRAP_KEYS skin on each ride, shot
// "<ride>-<key>". Run it at each width (a phone's 390 too):
//   node game/tools/playtest.mjs --url <origin>/world --script game/tools/wrap-photo-steps.js --shots <dir> \
//     --width 390 --height 844
const WRAP_KEYS = ["launch", "snowynight", "aurora"];
const NAMES = { launch: "Launch Day Wrap", snowynight: "Snowy Night Wrap", aurora: "Northern Lights Wrap", sendmas: "Sendmas Wrap" };
await until(() => window.meta?.scene, 120000);
const THREE = await import("three");
const { bikeModel } = await import("/js/meta/bike/model.js");
const { carModel } = await import("/js/meta/circuit/model.js");
const { wrapVehicle } = await import("/js/meta/wrap.js");

const canvas = document.createElement("canvas");
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
const label = document.createElement("div");
label.style.cssText = "position:fixed;left:16px;top:16px;z-index:100000;font:700 18px system-ui;color:#0b1408;background:#f4f6f0;padding:8px 12px;border-radius:10px";
document.body.append(canvas, label);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(devicePixelRatio);
r.setSize(innerWidth, innerHeight, false);
r.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#bfe3ff");
scene.add(new THREE.HemisphereLight("#ffffff", "#6b7d55", 1.6));
const sun = new THREE.DirectionalLight("#ffffff", 2.4);
sun.position.set(4, 8, 6);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshStandardMaterial({ color: "#8fbf6a", roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const cam = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 200);

/** Frames `root` (by `part` of it: a car's body, not its headlight beam) from its front-left three-quarters, near
 *  enough to fill a wide or a tall picture. */
function frame(root, part = root) {
  const box = new THREE.Box3().setFromObject(part);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  root.position.y -= box.min.y;
  c.y -= box.min.y;
  const span = Math.max(size.x, size.z) * 1.05, fit = Math.min(1, cam.aspect);
  const d = span / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / fit;
  cam.position.set(c.x + d * 0.62, c.y + d * 0.32, c.z + d * 0.72);
  cam.lookAt(c);
}
const out = { width: innerWidth, bike: {}, car: {} };
const counted = (root, key) => {
  let n = 0;
  root.traverse((o) => o.isMesh && (o.material?.name ?? "").endsWith(`_Wrap_${key}`) && n++);
  return n;
};
for (const [ride, make, title] of [["bike", () => bikeModel(), "Send Mountain Bike"], ["car", () => carModel("driftline"), "Sky Circuit car"]]) {
  const root = make();
  if (root.userData.beam) root.userData.beam.visible = false;
  scene.add(root);
  root.updateMatrixWorld(true);
  frame(root, root.userData.body ?? root);
  for (const key of WRAP_KEYS) {
    wrapVehicle(root, key);
    out[ride][key] = counted(root, key);
    label.textContent = `${NAMES[key]} · ${title}`;
    r.render(scene, cam);
    await sleep(400);
    await shot(`${ride}-${key}`);
  }
  scene.remove(root);
}
return out;
