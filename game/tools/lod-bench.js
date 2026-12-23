// The cost of other players, near and far (public/js/meta/lod.js): a playtest step script.
//   node game/tools/playtest.mjs --url "http://127.0.0.1:PORT/?quality=high" --title --script game/tools/lod-bench.js
//                                --shots <dir> --width 1280 --height 800 --timeout 1700000
// It enters the world as a guest, then adds 1, 20 and 60 simulated remote players through the social layer
// (metaSocial.players, as the server's join and snapshots would), spread through the view from 4 to 90 m, a
// quarter of them flying, all walking little circles; and 20 all within 20 m. For each it measures, with the
// distant-player stand-in off (lod.far = 1e9) and on, twice each: the scene's draw calls and triangles, the CPU
// time per frame of all requestAnimationFrame work, the render's time (also with gl.finish, so the GPU's share
// counts), the fps and the 95th-percentile frame; and the players' own draw calls (the same view with their roots
// hidden, subtracted). The camera's idle drift is held off so every measure sees the same view.
async function enterWorld() {
  await sleep(1500);
  if (document.querySelector(".title-screen")) {
    const btn = (re) => [...document.querySelectorAll(".title-screen button")].find((b) => re.test(b.innerText));
    const cont = btn(/Continue/);
    if (cont) cont.click();
    else btn(/New game/)?.click();
    await sleep(600);
    btn(/Skip the Send ID/)?.click();
    await sleep(500);
    const inp = document.querySelector(".title-input");
    if (inp) inp.value = "Tester";
    btn(/forge/i)?.click();
  }
  let ok = await until(() => window.meta && document.querySelector(".meta-layer") && window.metaSocial, 60000);
  if (!ok) { (await import("/js/nav.js")).go("world"); ok = await until(() => window.meta && document.querySelector(".meta-layer") && window.metaSocial, 120000); }
  await sleep(2500);
  for (let i = 0; i < 6; i++) {
    const d = document.querySelector(".dlg.open");
    if (!d) break;
    d.querySelector(".dlg-actions button:last-child, .dlg-actions button")?.click();
    await sleep(500);
  }
  for (let i = 0; i < 3; i++) {
    const x = document.querySelector(".sheet.open .sheet-x");
    if (!x) break;
    x.click();
    await sleep(600);
  }
  return Boolean(ok);
}
const ok = await enterWorld();
if (!ok) return { ok };
// the camera drifts round you after 9 s without input (camera.js): keep it still so every measure sees the same view
setInterval(() => (meta.controls.state.lastInput = performance.now()), 500);
await sleep(2000);
const gl = meta.engine.renderer.getContext();
// timing: every rAF callback's own time (the world's frame, the social layer's, the HUD's), per world frame
let cbMs = 0, frames = 0, renderMs = 0, finish = false, calls = 0, tris = 0;
const rAF = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (cb) => rAF((ts) => { const t0 = performance.now(); cb(ts); cbMs += performance.now() - t0; });
const render = meta.engine.render;
meta.engine.render = (dt) => { const t0 = performance.now(); render(dt); if (finish) gl.finish(); renderMs += performance.now() - t0; frames++; const s = meta.engine.sceneInfo; calls += s.calls; tris += s.triangles; };
let ivals = [], lastTs = 0;
const tick = (ts) => { if (lastTs) ivals.push(ts - lastTs); lastTs = ts; rAF(tick); };
rAF(tick);
async function measure(ms, withFinish) {
  finish = withFinish; cbMs = frames = renderMs = calls = tris = 0; ivals = []; lastTs = 0;
  await sleep(ms);
  const n = Math.max(1, frames);
  ivals.sort((a, b) => a - b);
  return { frames, cpuMs: +(cbMs / n).toFixed(2), renderMs: +(renderMs / n).toFixed(2), calls: Math.round(calls / n), ktris: +(tris / n / 1000).toFixed(1), fps: +(1000 / (ivals.reduce((s, v) => s + v, 0) / Math.max(1, ivals.length))).toFixed(1), p95: +(ivals[Math.floor(ivals.length * 0.95)] ?? 0).toFixed(1) };
}
const P = meta.player.pos, cam = meta.camera;
const fwd = new meta.engine.THREE.Vector3();
let simIds = [], timer = 0, t0 = performance.now();
function spawn(N, d0, d1) {
  cam.getWorldDirection(fwd);
  const yaw0 = Math.atan2(fwd.x, fwd.z);
  const homes = [];
  for (let i = 0; i < N; i++) {
    const d = N === 1 ? (d0 + d1) / 2 : d0 + (d1 - d0) * (i / (N - 1));
    const a = N === 1 ? yaw0 : yaw0 + ((((i * 0.618034) % 1) - 0.5) * 2) * (30 * Math.PI / 180);
    const x = P.x + Math.sin(a) * d, z = P.z + Math.cos(a) * d;
    const fly = i % 4 === 3;
    const g = meta.colliders.ground(x, z, 60, 0.5);
    const y = fly ? 12 + (i % 5) * 4 : g > -Infinity ? g : 0;
    homes.push({ id: 900000 + i, x, y, z, fly });
    const hue = (i * 47) % 360;
    metaSocial.players.join({ id: 900000 + i, account: 0, name: `Sim${i}`, p: [x, y, z], ry: 0, a: fly ? 6 : 1, colors: { primary: `hsl(${hue},80%,55%)`, secondary: `hsl(${(hue + 40) % 360},85%,65%)`, accent: `hsl(${(hue + 180) % 360},90%,60%)` }, loadout: {} });
  }
  simIds = homes.map((h) => h.id);
  clearInterval(timer);
  timer = setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    metaSocial.players.states(homes.map((h, i) => { const a = t * 0.9 + i; return [h.id, h.x + Math.cos(a) * 3, h.y, h.z + Math.sin(a) * 3, a + Math.PI, h.fly ? 6 : 1]; }));
  }, 100);
}
function clear() { clearInterval(timer); for (const id of simIds) metaSocial.players.leave(id); simIds = []; }
const out = {};
const lodOff = () => ((meta.entities.lod.far = 1e9), (meta.entities.lod.near = 1e9 - 1));
const lodOn = () => ((meta.entities.lod.far = 30), (meta.entities.lod.near = 24));
async function own(ms) {
  const roots = simIds.map((id) => meta.entities.get(`p:${id}`)?.root).filter(Boolean);
  const shown = await measure(ms, false);
  for (const r of roots) r.visible = false;
  const hidden = await measure(ms, false);
  for (const r of roots) r.visible = true;
  return shown.calls - hidden.calls;
}
out.base = await measure(3000, false);
for (const [label, N, d0, d1] of [["n1", 1, 45, 45], ["n20", 20, 4, 90], ["n60", 60, 4, 90], ["near20", 20, 4, 20]]) {
  spawn(N, d0, d1);
  await sleep(3500); // models in, shaders compiled
  const r = { players: metaSocial.players.size, off: [], on: [] };
  for (let rep = 0; rep < 2; rep++) {
    lodOff();
    await sleep(1000);
    r.off.push(await measure(3000, false));
    lodOn();
    await sleep(1000);
    r.on.push(await measure(3000, false));
  }
  r.lod = meta.entities.lodStats();
  r.ownOn = await own(800);
  lodOff();
  await sleep(600);
  r.ownOff = await own(800);
  lodOn();
  r.finishOff = (lodOff(), await sleep(800), await measure(1500, true));
  r.finishOn = (lodOn(), await sleep(800), await measure(1500, true));
  out[label] = r;
  if (label === "n60") await shot("bench-n60-lod");
  clear();
  await sleep(800);
}
out.base2 = await measure(3000, false);
return out;
