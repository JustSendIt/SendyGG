// playtest.mjs steps for a fall from space (peak/reentry.js: the ball of fire): as a guest in the 3D world, drops from
// 1,100 m over the Send Spire's field, a ski area and the islands (into the sea), all the way down, rendering a frame every
// 0.25 s and reading its brightness (a black screen reads near 0). Every sample checks the camera and the player are
// finite, the fire's own numbers (heat, light, uniforms, embers) are finite, and the WebGL context is still there.
// Fails (returns `bad`) on a black frame, a NaN anywhere, or a lost context. Run it at each quality: no ?quality= (Auto),
// ?quality=high, ?quality=low; at 1280 and 390 wide.
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world" + location.search);
const ready = await until(() => window.meta && window.meta.player && window.meta.skiReady, 120000);
if (!ready) return { noWorld: true, path: location.pathname };
await window.meta.skiReady;
const pk = await until(() => window.metaPeak, 30000);
if (!pk) return { noPeak: true };
await sleep(2500);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll("button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const W = window.meta, P = W.player, E = W.engine, cam = W.camera, gl = E.renderer.getContext();
let lost = 0;
E.renderer.domElement.addEventListener("webglcontextlost", () => lost++);
const px = new Uint8Array(4);
const lit = () => {
  E.render(0);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  let sum = 0, n = 0, dark = 0;
  for (let i = 1; i < 8; i++)
    for (let j = 1; j < 6; j++) {
      gl.readPixels(Math.floor((w * i) / 8), Math.floor((h * j) / 6), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const v = (px[0] + px[1] + px[2]) / 3;
      sum += v;
      n++;
      if (v < 3) dark++;
    }
  return { avg: Math.round(sum / n), dark, n };
};
const fin = (v) => Number.isFinite(v);
const vfin = (v) => v && fin(v.x) && fin(v.y) && fin(v.z);
const r1 = (v) => Math.round(v * 10) / 10;
const spots = [
  ["spire field", pk.S.lz.x, pk.S.lz.z],
  ["send summit", 740, 160],
  ["islands", 60, 40], // (last: it ends in the sea, and a swimmer stays a swimmer through the next warp)
];
const out = { level: E.level ?? null, quality: new URLSearchParams(location.search).get("quality") ?? "auto", drops: [], bad: [] };
for (const [name, x, z] of spots) {
  // each drop from Send Town's ground (not the snow, where skis would come on, nor the sea): a fall from space begins
  // with you flying up there, on foot
  pk.stopSki?.();
  W.snapTo([12, 2, -4], 0);
  await sleep(600);
  P.state.grounded = false;
  P.state.flying = false;
  W.snapTo([x, 1100, z], 0);
  P.vel.set(0, 0, 0);
  W.bus.emit("teleport", { reason: "warp", p: P.pos, region: "space" });
  await sleep(300); // (out of the water you were in, off the ground: a fall again)
  const d = { name, samples: 0, minAvg: 999, maxHeat: 0, vMax: 0, landedAt: null };
  const t0 = performance.now();
  while (performance.now() - t0 < 40000) {
    await sleep(250);
    const f = lit(), st = pk.fire.stats?.() ?? {};
    d.samples++;
    d.minAvg = Math.min(d.minAvg, f.avg);
    d.maxHeat = Math.max(d.maxHeat, pk.fire.heatOf("me"));
    if (!P.grounded) d.vMax = Math.max(d.vMax, -P.vel.y);
    const problems = [];
    if (f.dark === f.n) problems.push("black frame");
    if (!vfin(cam.position) || !vfin(P.pos) || !vfin(P.vel)) problems.push("camera or player not finite");
    if (st.finite === false) problems.push(`fire not finite: ${JSON.stringify(st)}`);
    if (lost || gl.isContextLost()) problems.push("webgl context lost");
    if (problems.length) out.bad.push({ spot: name, y: r1(P.pos.y), vy: r1(P.vel.y), heat: r1(pk.fire.heatOf("me")), avg: f.avg, dark: f.dark, problems });
    if (d.samples === 8) await shot(`reentry-${name.replace(/\s+/g, "-")}`);
    if (d.samples > 2 && (P.grounded || P.state.swim || P.pos.y < 2)) {
      d.landedAt = r1(performance.now() - t0) / 1000;
      break;
    }
  }
  out.drops.push(d);
  await sleep(1500);
}
out.level2 = E.level ?? null;
return out;
