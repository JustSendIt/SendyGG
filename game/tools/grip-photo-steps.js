// playtest.mjs steps that photograph Sendlings holding hand pieces (avatar.js hang), in a daylight studio
// drawn over any game page: each piece close up on the hand from three sides (front, the hand's outside, above-behind),
// a sheet of GRID pieces per shot "grips-<n>". ?ids=243,26 picks the pieces, ?use=1 shows each one's use (held.js
// MOVES) instead: the whole Sendling at its windup, peak and follow-through, ?left=1 holds either-hand pieces in the left hand.
//   node game/tools/playtest.mjs --url "<origin>/?ids=243,26" --script game/tools/grip-photo-steps.js --shots <dir>
const THREE = await import("three");
const { createAvatar } = await import("/js/meta/avatar.js");
const { loadManifest } = await import("/js/meta/assets.js");
await loadManifest();
const man = await (await fetch("/models/wardrobe/manifest.json")).json();
const q = new URLSearchParams(location.search);
const LEFT = q.get("left") === "1";
const USE = q.get("use") === "1";
const all = Object.entries(man.items).filter(([, v]) => v.slot === "hand" || v.slot === "handLeft").map(([k]) => Number(k));
const ids = q.get("ids") ? q.get("ids").split(",").map(Number) : all;
const GRID = Number(q.get("grid") || 8);
const ZOOM = Number(q.get("zoom") || 1.1); // the camera's distance from the hand (m)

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
const cam = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
const label = (txt, x, y) => {
  const d = document.createElement("div");
  d.style.cssText = `position:fixed;left:${x + 4}px;top:${y + 2}px;z-index:100000;font:600 11px system-ui;color:#0b1408;background:#f4f6f0cc;padding:1px 4px;border-radius:4px`;
  d.textContent = txt;
  document.body.append(d);
  return d;
};
const VIEWS = [
  [0, 0.25, 1], // front
  [1, 0.2, 0.15], // the hand's outside
  [-0.35, 0.9, -0.9], // above, behind
];
const cellW = Math.floor(innerWidth / VIEWS.length), rows = GRID, cellH = Math.floor(innerHeight / rows);
const tmp = new THREE.Vector3();
let sheet = 0;
for (let i = 0; i < ids.length; i += rows) {
  const batch = ids.slice(i, i + rows);
  const avs = [];
  r.setScissor(0, 0, innerWidth, innerHeight);
  r.setViewport(0, 0, innerWidth, innerHeight);
  r.setClearColor("#cfeaff");
  r.clear();
  for (const d of document.querySelectorAll("div")) d.remove();
  for (const [row, id] of batch.entries()) {
    const it = man.items[id];
    const av = createAvatar({ shadows: false });
    await av.ready;
    av.setBlob?.(false);
    const slot = it.slot === "handLeft" || LEFT ? "handL" : "hand";
    await av.hang(`w${slot === "hand" ? 5 : 4}`, slot, `/${it.file}`, { turn: slot === "handL" && it.slot === "hand" });
    scene.add(av.root);
    for (let k = 0; k < 4; k++) av.update(0.016, k * 0.016);
    if (USE) {
      // the whole Sendling from 3/4 in front, at three moments of its use: the windup, the peak, the follow-through
      const side = slot === "handL" ? "L" : "R";
      const info = av.use(side);
      const peak = info?.peak ?? 0.3, times = [peak * 0.55, peak, Math.min((info?.dur ?? 1) - 0.05, peak + 0.2)];
      let at = 0;
      for (const [c, tm] of times.entries()) {
        while (at < tm) av.update(0.016, 1 + at), (at += 0.016);
        av.root.updateMatrixWorld(true);
        const s = side === "L" ? -1 : 1;
        cam.position.set(2.4 * s, 1.5, 3.6);
        cam.lookAt(0, 1.0, 0);
        cam.aspect = cellW / cellH;
        cam.updateProjectionMatrix();
        const x = c * cellW, y = innerHeight - (row + 1) * cellH;
        r.setViewport(x, y, cellW, cellH);
        r.setScissor(x, y, cellW, cellH);
        r.render(scene, cam);
      }
      label(`${id} ${it.name} · ${info?.move ?? "none"}`, 0, row * cellH);
      scene.remove(av.root);
      continue;
    }
    av.root.updateMatrixWorld(true);
    const hand = av.attach[slot] ?? av.root;
    hand.getWorldPosition(tmp);
    for (const [c, v] of VIEWS.entries()) {
      const s = slot === "handL" ? -1 : 1;
      cam.position.set(tmp.x + v[0] * s * ZOOM, tmp.y + v[1] * ZOOM + 0.1 * ZOOM, tmp.z + v[2] * ZOOM);
      cam.lookAt(tmp.x, tmp.y + 0.11 * ZOOM, tmp.z);
      cam.aspect = cellW / cellH;
      cam.updateProjectionMatrix();
      const x = c * cellW, y = innerHeight - (row + 1) * cellH;
      r.setViewport(x, y, cellW, cellH);
      r.setScissor(x, y, cellW, cellH);
      r.render(scene, cam);
    }
    label(`${id} ${it.name}`, 0, row * cellH);
    scene.remove(av.root);
    avs.push(av);
  }
  await shot(`grips-${String(++sheet).padStart(2, "0")}`);
}
return { pieces: ids.length, sheets: sheet };
