// playtest.mjs steps that photograph Sendlings wearing face pieces (sendlings/dress.js, the game's own drawing) in a
// daylight studio drawn over the world page: "face-pieces" (Season Hall's eight face pieces, one a Sendling) and
// "eyes-and-face" (an eye piece and a face piece on at once: never one off for the other, fitted where they'd cross).
//   node game/tools/playtest.mjs --url <origin>/world --script game/tools/face-photo-steps.js --shots <dir> --width 390 --height 844
const FACE = [356, 357, 358, 359, 360, 361, 362, 363];
const BOTH = [[117, 362], [159, 358], [168, 361], [203, 363]]; // [eyes, face]: Cool Shades, Brass Goggles, Aviators, Tinted Shades
await until(() => window.meta?.scene, 120000);
const THREE = await import("three");
const { createAvatar } = await import("/js/meta/avatar.js");
const { dressAvatar } = await import("/js/meta/sendlings/dress.js");
const { wardrobeLedgerId } = await import("/js/meta/sendlings/data.js");
const man = await (await fetch("/models/wardrobe/manifest.json")).json();

const canvas = document.createElement("canvas");
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
const label = document.createElement("div");
label.style.cssText = "position:fixed;left:12px;top:12px;right:12px;z-index:100000;font:700 16px system-ui;color:#0b1408;background:#f4f6f0;padding:8px 12px;border-radius:10px";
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
const wide = innerWidth > innerHeight;

/** Sendlings in a grid (4 a row wide, 2 tall), each dressed in `worn` pieces; their names underneath. */
async function lineup(looks, title, shotName) {
  const group = new THREE.Group();
  scene.add(group);
  const cols = wide ? Math.min(4, looks.length) : 2, rows = Math.ceil(looks.length / cols);
  const names = [];
  for (const [i, pieces] of looks.entries()) {
    const av = createAvatar({ shadows: false });
    av.setBlob?.(false);
    await av.ready;
    const worn = Array(16).fill(0n);
    for (const [slot, t] of pieces) worn[slot] = wardrobeLedgerId(t);
    await dressAvatar(av, { sendling: { id: i + 1, name: "", level: 1, worn } }, {});
    const c = i % cols, rw = Math.floor(i / cols);
    av.root.position.set((c - (cols - 1) / 2) * 1.7, -rw * 2.3, 0);
    av.root.rotation.y = 0.25;
    av.update(0.016, 0.5);
    group.add(av.root);
    names.push(pieces.map(([, t]) => man.items[t]?.name).join(" + "));
  }
  const w = cols * 1.7, h = rows * 2.3;
  const fit = Math.max(w / cam.aspect, h);
  const d = (fit / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) * 1.05;
  cam.position.set(0, 1.1 - (rows - 1) * 1.15, d);
  cam.lookAt(0, 1.0 - (rows - 1) * 1.15, 0);
  label.textContent = `${title}: ${names.join(" · ")}`;
  for (let k = 0; k < 3; k++) (r.render(scene, cam), await sleep(300));
  await shot(shotName);
  scene.remove(group);
  return names;
}
const out = {};
out.face = await lineup(FACE.map((t) => [[1, t]]), "Season Hall face pieces", "face-pieces");
out.both = await lineup(BOTH.map(([e, f]) => [[2, e], [1, f]]), "Eyes and face on at once", "eyes-and-face");
return out;
