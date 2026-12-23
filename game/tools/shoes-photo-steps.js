// playtest.mjs steps that photograph Sendlings in body pieces and shoes (sendlings/dress.js, the game's own drawing) in a
// daylight studio drawn over the page (the owner, 2026-12-04: body pieces flush, covering the area between the legs; a
// shoe slot): "body-front", "body-back" and "body-low" (body pieces on the hull, their seat under it, from three angles),
// "shoes" and "shoes-side" (Season Hall's pairs), and "dressed-run" (a body piece and shoes mid-stride: each shoe rides
// its leg). Any page of the game will do: it needs only the import map.
//   node game/tools/playtest.mjs --url <origin>/world --script game/tools/shoes-photo-steps.js --shots <dir> --width 1280 --height 900
const BODY = [19, 2, 22, 98, 68, 307, 43, 191];
const SHOES = [376, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386, 387, 388];
const DRESSED = [[22, 376], [2, 380], [98, 387], [191, 383]]; // [body, feet]
const THREE = await import("three");
await (await import("/js/meta/assets.js")).loadManifest(); // (the world page has it already: the Sendling model's file)
const { createAvatar } = await import("/js/meta/avatar.js");
const { dressAvatar } = await import("/js/meta/sendlings/dress.js");
const { wardrobeLedgerId } = await import("/js/meta/sendlings/data.js");
const man = await (await fetch("/models/wardrobe/manifest.json")).json();

const canvas = document.createElement("canvas");
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
const label = document.createElement("div");
label.style.cssText = "position:fixed;left:12px;top:12px;right:12px;z-index:100000;font:700 15px system-ui;color:#0b1408;background:#f4f6f0;padding:8px 12px;border-radius:10px";
document.body.append(canvas, label);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(devicePixelRatio);
r.setSize(innerWidth, innerHeight, false);
r.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#cfeaff");
scene.add(new THREE.HemisphereLight("#ffffff", "#6b7d55", 1.7));
const sun = new THREE.DirectionalLight("#ffffff", 2.2);
sun.position.set(2, 6, 8);
scene.add(sun);
const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 200);

/** Sendlings in a row (or two), each wearing `pieces` ([slot, type]); turned `yaw`, seen from `eye` (height) looking
 *  at `at`; `run`: mid-stride. Their names underneath. */
async function lineup(looks, title, shotName, { yaw = 0.35, eye = 1.1, at = 1.0, run = false, zoom = 1.0 } = {}) {
  const group = new THREE.Group();
  scene.add(group);
  const cols = Math.min(looks.length, 7), rows = Math.ceil(looks.length / cols);
  const avs = [];
  for (const [i, pieces] of looks.entries()) {
    const av = createAvatar({ shadows: false });
    av.setBlob?.(false);
    await av.ready;
    const worn = Array(16).fill(0n);
    for (const [slot, t] of pieces) worn[slot] = wardrobeLedgerId(t);
    await dressAvatar(av, { sendling: { id: i + 1, name: "", level: 1, worn } }, {});
    const c = i % cols, rw = Math.floor(i / cols);
    av.root.position.set((c - (cols - 1) / 2) * 1.6, -rw * 2.3, 0);
    av.root.rotation.y = yaw;
    group.add(av.root);
    avs.push(av);
  }
  // a few frames, so the clips and the limbs' parts settle (mid-stride when running)
  for (let f = 0; f < (run ? 23 : 3); f++) {
    for (const av of avs) {
      if (run) av.setMotion?.({ speed: 8, run: true, grounded: true, vy: 0 });
      av.update(1 / 60, f / 60);
    }
  }
  const w = cols * 1.6, h = rows * 2.3;
  const fit = Math.max(w / cam.aspect, h) / zoom;
  const d = (fit / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) * 1.05;
  cam.position.set(0, eye - (rows - 1) * 1.15, d);
  cam.lookAt(0, at - (rows - 1) * 1.15, 0);
  label.textContent = `${title}: ${looks.map((p) => p.map(([, t]) => man.items[t]?.name).join(" + ")).join(" · ")}`;
  for (let k = 0; k < 3; k++) (r.render(scene, cam), await sleep(300));
  await shot(shotName);
  scene.remove(group);
  return looks.map((p) => p.map(([, t]) => man.items[t]?.name).join(" + "));
}
const out = {};
const body = BODY.map((t) => [[0, t]]);
out.body = await lineup(body, "Body pieces, front", "body-front");
await lineup(body, "Body pieces, back", "body-back", { yaw: Math.PI + 0.35 });
await lineup(body, "Body pieces, from below: the seat covers the area between the legs", "body-low", { eye: -0.9, at: 0.7 });
out.shoes = await lineup(SHOES.map((t) => [[10, t]]), "Season Hall shoes", "shoes", { eye: 0.9, at: 0.45, zoom: 1.2 });
await lineup(SHOES.slice(0, 7).map((t) => [[10, t]]), "Season Hall shoes, side", "shoes-side", { yaw: 1.4, eye: 0.6, at: 0.35, zoom: 1.5 });
out.dressed = await lineup(DRESSED.map(([b, f]) => [[0, b], [10, f]]), "A body piece and shoes, running", "dressed-run", { yaw: 1.2, run: true });
// every shoe rides its own leg: its parts hang on the legs (avatar.js onLimbs), not on the body
const av = createAvatar({ shadows: false });
await av.ready;
const worn = Array(16).fill(0n);
worn[10] = wardrobeLedgerId(376);
await dressAvatar(av, { sendling: { id: 1, name: "", level: 1, worn } }, {});
const legs = [];
av.root.traverse((o) => {
  const m = /_Leg_([LR])$/.exec(o.name);
  if (m && o.name.startsWith("Wardrobe_376")) legs.push(`${m[1]}:${o.parent?.name ?? ""}`);
});
out.shoeParts = legs.sort();
return out;
