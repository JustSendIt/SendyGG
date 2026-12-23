// playtest.mjs steps for game/tools/reach.mjs: as a guest in the 3D world, stands at every place's door and every
// island's arrival and reads what's underfoot (ground), whether a wall overlaps you, and how bright a fresh frame is
// (a black screen reads near 0); then walks every bridge's middle for gaps and walls. Returns them all as JSON.
// the title screen: explore as a guest, then the 3D world
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
const ready = await until(() => window.meta && window.meta.places && window.meta.player && window.meta.stats && window.meta.stats().pos, 120000);
if (!ready) return { noWorld: true, path: location.pathname, metaKeys: window.meta ? Object.keys(window.meta).slice(0, 20) : null };
await sleep(4000);
const M = window.meta, gl = M.engine.renderer.getContext();
const px = new Uint8Array(4 * 64);
function lit() {
  M.engine.render(0);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  let sum = 0, n = 0;
  for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.4], [0.75, 0.4], [0.5, 0.75], [0.3, 0.7], [0.7, 0.7]]) {
    gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    sum += px[0] + px[1] + px[2];
    n++;
  }
  return Math.round(sum / n / 3);
}
const probe = (p) => {
  const g = M.colliders.ground(p.x, p.z, p.y + 3, 0.4);
  const v = { x: p.x, y: 0, z: p.z };
  const inWall = M.colliders.push(v, 0.35, p.y + 0.1, p.y + 1.6);
  return { g: g === -Infinity ? null : Math.round(g * 100) / 100, wall: inWall ? Math.round(Math.hypot(v.x - p.x, v.z - p.z) * 100) / 100 : 0 };
};
const out = { places: [], arrivals: [], errors: [] };
for (const id of M.places.keys()) {
  M.standAt(id, { facingDoor: true });
  await sleep(500);
  for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
  const p = M.player.pos;
  out.places.push({ id, pos: [p.x, p.y, p.z].map((v) => Math.round(v * 10) / 10), ...probe(p), lit: lit(), region: M.stats().region });
}
for (const [r, a] of Object.entries(M.layout.arrivals)) {
  M.snapTo([a.x, 0.6, a.z], a.ry);
  await sleep(500);
  for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
  const p = M.player.pos;
  out.arrivals.push({ r, pos: [p.x, p.y, p.z].map((v) => Math.round(v * 10) / 10), ...probe(p), lit: lit() });
}
// every bridge, end to end: ground all along its middle, nothing in the way
out.bridges = [];
for (const b of M.layout.bridges) {
  let gaps = 0, walls = 0, low = 0;
  for (let k = 0; k <= 40; k++) {
    const x = b.ax + (b.bx - b.ax) * (k / 40), z = b.az + (b.bz - b.az) * (k / 40);
    const g = M.colliders.ground(x, z, 6, 0.4);
    if (g === -Infinity) gaps++;
    else if (g < -1) low++;
    const v = { x, y: 0, z };
    if (M.colliders.push(v, 0.35, (g === -Infinity ? 0 : g) + 0.1, (g === -Infinity ? 0 : g) + 1.6)) walls++;
  }
  out.bridges.push({ from: b.from, to: b.to, gaps, low, walls });
}
out.lost = gl.isContextLost();
return out;
