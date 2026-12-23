// The World Kit editor under load, for black frames (a tools/playtest.mjs script): in a guest's sandbox it places 18
// pieces one after another, recolours 14, changes the world's colours (every piece built again), the ground and the
// sky, then deletes them all, reading 9 points of the screen right after every drawn frame. It fails if any frame is
// black (7 of the 9 points), and says after which edit.
//
//   node game/tools/playtest.mjs --url http://localhost:4931/sandboxworld --script game/tools/kit-stress.js --width 1280 --height 900
const gb = await until(() => [...document.querySelectorAll("button")].find((x) => /Explore as a guest/.test(x.textContent)), 12000);
if (gb) { gb.scrollIntoView({ block: "center" }); await sleep(400); await press(gb); }
await until(() => window.meta?.kit?.editor, 90000);
document.querySelector(".kit-scrim .kit-btn")?.click();
await sleep(2500);
const k = meta.kit, ed = k.editor, R = meta.engine.renderer, gl = R.getContext();
// every drawn frame: 9 points of what's on the screen, read right after the draw
const px = new Uint8Array(4), log = [];
let frames = 0, black = 0, dark = 0, phase = "start", lost = false;
R.domElement.addEventListener("webglcontextlost", () => (lost = true));
const er = meta.engine.render;
let resizes = 0;
meta.engine.render = (dt) => {
  const pr0 = R.getPixelRatio(), w0 = gl.drawingBufferWidth;
  er(dt);
  const changed = R.getPixelRatio() !== pr0 || gl.drawingBufferWidth !== w0;
  if (changed) resizes++;
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  let n = 0;
  for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) {
    gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (px[0] + px[1] + px[2] < 10) n++;
  }
  frames++;
  if (n >= 7) { black++; if (log.length < 30) log.push(`${changed ? "RESIZED " : ""}${phase}#${frames} after ${window.__last ?? "-"} (${Math.round(performance.now() - (window.__lastT ?? 0))} ms)`); }
  else if (n >= 4) dark++;
};
const refs = ["tower", "hall", "pavilion", "kiosk", "dome", "stage", "keep", "room", "roomlibrary", "fountain", "squaretower", "greathall"];
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const t0 = performance.now();
const stats = [];
const snap = (name) => stats.push({ name, s: Math.round((performance.now() - t0) / 1000), heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), geos: R.info.memory.geometries, tex: R.info.memory.textures, progs: R.info.programs?.length, calls: R.info.render.calls, tris: R.info.render.triangles, pieces: k.pieces.size, black, frames });
const done = (name) => window.__upto === name;
// place many, one after another
phase = "place";
for (let i = 0; i < 18; i++) {
  const a = (i / 18) * Math.PI * 2, r = 14 + (i % 3) * 8;
  const ref = rnd(refs); window.__last = ref; window.__lastT = performance.now();
  ed.add("kit", ref, "Piece", { x: Math.round(Math.sin(a) * r * 2) / 2, z: Math.round(Math.cos(a) * r * 2) / 2 }, { pick: false });
  await sleep(250);
}
await sleep(1500);
// recolour each (the piece's own colours)
snap("place");
if (done("place")) return { stats, blackAt: log, lost, resizes };
phase = "recolour";
for (const o of ed.doc.objects.filter((o) => o.kind === "kit").slice(0, 14)) {
  ed.select({ type: "piece", id: o.id });
  const next = JSON.parse(JSON.stringify(ed.doc));
  const it = next.objects.find((x) => x.id === o.id);
  it.tint = `#${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0")}`;
  it.tint2 = `#${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0")}`;
  ed.apply(next);
  await sleep(250);
}
// the world's colours (every piece built again)
snap("recolour");
if (done("recolour")) return { stats, blackAt: log, lost, resizes };
phase = "theme";
for (const key of ["accent", "building", "roof", "water", "trim"]) {
  const next = JSON.parse(JSON.stringify(ed.doc));
  window.__last = `theme.${key}`; window.__lastT = performance.now();
  next.theme[key] = `#${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0")}`;
  ed.apply(next);
  await sleep(900);
}
snap("theme");
if (done("theme")) return { stats, blackAt: log, lost, resizes };
phase = "ground";
{ const next = JSON.parse(JSON.stringify(ed.doc)); next.theme.ground = { ...(next.theme.ground ?? {}), top: "#556b2f" }; ed.apply(next); await sleep(2000); }
phase = "sky";
for (const sky of ["night", "dusk", "day"]) { const next = JSON.parse(JSON.stringify(ed.doc)); next.theme.sky = sky; ed.apply(next); await sleep(1200); }
// delete them again
phase = "delete";
for (const o of ed.doc.objects.filter((o) => o.id !== "welcome")) {
  const next = JSON.parse(JSON.stringify(ed.doc));
  next.objects = next.objects.filter((x) => x.id !== o.id);
  ed.apply(next);
  await sleep(150);
}
await sleep(1500);
snap("delete");
phase = "end";
if (black) throw new Error(`${black} black frame(s): ${log.join("; ")}`);
return { stats, frames, black, dark, blackAt: log, lost, secs: Math.round((performance.now() - t0) / 1000), calls: R.info.render.calls, programs: R.info.programs?.length, geometries: R.info.memory.geometries, textures: R.info.memory.textures };
