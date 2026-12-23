// playtest.mjs steps that photograph a Sendling's hands (avatar.js) in a daylight studio drawn over any game
// page: for each set of hand pieces (?sets=26|243+373|217|none, "+" a left-hand piece, "none" empty hands), one sheet
// "hands-<n>" with a row per pose (rest, walking, running, flying, on a chairlift, on a jet ski, the piece's use at its
// peak, the fight guard) and a column per view (front, back, the right hand's side, the left hand's side, over the
// shoulder as you play). ?zoom= the camera's distance (m); ?near=hand (or handL) frames that hand close up instead.
//   node game/tools/playtest.mjs --url "<origin>/?sets=26,243+373,none" --script game/tools/hands-photo-steps.js --shots <dir>
const THREE = await import("three");
const { createAvatar } = await import("/js/meta/avatar.js");
const { loadManifest } = await import("/js/meta/assets.js");
await loadManifest();
const man = await (await fetch("/models/wardrobe/manifest.json")).json();
const q = new URLSearchParams(location.search);
const SETS = (q.get("sets") || "none,26,243+373,217").split(",");
const ZOOM = Number(q.get("zoom") || 2.6);
const POSES = (q.get("poses") || "rest,walk,run,fly,chair,jet,use,guard").split(",");
const NEAR = q.get("near");

const canvas = document.createElement("canvas");
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
document.body.append(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(1);
r.setSize(innerWidth, innerHeight, false);
r.outputColorSpace = THREE.SRGBColorSpace;
r.toneMapping = THREE.NeutralToneMapping;
r.setScissorTest(true);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight("#ffffff", "#6b7d55", 1.6));
const sun = new THREE.DirectionalLight("#ffffff", 2.2);
sun.position.set(2, 6, 8);
scene.add(sun);
const back = new THREE.DirectionalLight("#ffffff", 1.2);
back.position.set(-2, 4, -8);
scene.add(back);
const cam = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
const label = (txt, x, y) => {
  const d = document.createElement("div");
  d.style.cssText = `position:fixed;left:${x + 4}px;top:${y + 2}px;z-index:100000;font:600 11px system-ui;color:#0b1408;background:#f4f6f0cc;padding:1px 4px;border-radius:4px`;
  d.textContent = txt;
  document.body.append(d);
};
// camera spots round the Sendling (it faces +z; its "hand" slot is on +x), and what each looks at
const VIEWS = [
  ["front", [0, 1.15, 1], [0, 0.95, 0]],
  ["back", [0, 1.15, -1], [0, 0.95, 0]],
  ["hand side", [1, 1.05, 0.25], [0, 0.95, 0]],
  ["handL side", [-1, 1.05, 0.25], [0, 0.95, 0]],
  ["over the shoulder", [0.35, 2.15, -2.1], [0, 1.0, 0.6]],
];
const cellW = Math.floor(innerWidth / VIEWS.length), cellH = Math.floor(innerHeight / POSES.length);
const info = [];
let sheet = 0;
for (const set of SETS) {
  r.setScissor(0, 0, innerWidth, innerHeight);
  r.setViewport(0, 0, innerWidth, innerHeight);
  r.setClearColor("#cfeaff");
  r.clear();
  for (const d of document.querySelectorAll("div")) d.remove();
  const [R, L] = set === "none" ? [] : set.split("+").map(Number);
  for (const [row, pose] of POSES.entries()) {
    const av = createAvatar({ shadows: false });
    await av.ready;
    av.setBlob?.(false);
    if (R) await av.hang("w5", man.items[R].slot === "handLeft" ? "handL" : "hand", `/${man.items[R].file}`);
    if (L) await av.hang("w4", "handL", `/${man.items[L].file}`, { turn: man.items[L].slot === "hand" });
    scene.add(av.root);
    const m = { speed: 0, run: false, grounded: true, vy: 0, fly: false, ski: 0, jet: 0 };
    if (pose === "walk") Object.assign(m, { speed: 3 });
    if (pose === "run") Object.assign(m, { speed: 8, run: true });
    if (pose === "fly") Object.assign(m, { fly: true, grounded: false });
    if (pose === "chair") Object.assign(m, { ski: 4 });
    if (pose === "jet") Object.assign(m, { jet: 1 });
    av.setMotion(m);
    if (pose === "guard") av.guarding(true);
    let t = 0;
    const run = (s) => {
      for (const end = t + s; t < end; t += 1 / 60) av.update(1 / 60, 1 + t);
    };
    run(pose === "walk" || pose === "run" ? 0.9 : 0.6);
    if (pose === "use") {
      const u = av.use(R ? "R" : "L");
      run(u ? u.peak : 0);
    }
    av.root.updateMatrixWorld(true);
    const hand = NEAR && av.attach[NEAR]?.getWorldPosition(new THREE.Vector3());
    for (const [c, [, p, at]] of VIEWS.entries()) {
      const far = c === 4 ? 1 : ZOOM;
      if (hand) {
        const d = new THREE.Vector3(p[0], c === 4 ? 0.9 : 0.25, p[2]).normalize().multiplyScalar(ZOOM);
        cam.position.copy(hand).add(d);
        cam.lookAt(hand);
      } else {
        cam.position.set(p[0] * far, p[1] + (c === 4 ? 0 : 0.1), p[2] * far);
        cam.lookAt(...at);
      }
      cam.aspect = cellW / cellH;
      cam.updateProjectionMatrix();
      const x = c * cellW, y = innerHeight - (row + 1) * cellH;
      r.setViewport(x, y, cellW, cellH);
      r.setScissor(x, y, cellW, cellH);
      r.render(scene, cam);
    }
    label(`${set} · ${pose}`, 0, row * cellH);
    scene.remove(av.root);
    av.dispose?.();
  }
  for (const [c, [name]] of VIEWS.entries()) label(name, c * cellW + cellW / 2 - 30, innerHeight - 18);
  await shot(`hands-${String(++sheet).padStart(2, "0")}`);
}
return { sheets: sheet, info };
