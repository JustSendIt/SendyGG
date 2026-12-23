// playtest.mjs steps for the Christmas trees (meta/xmas.js): as a guest in the 3D world (?xmas=1), frames Send Town's
// tree, an island's and a ski plaza's from a camera seat in the day and at night, then one from far off (the stand-in),
// and reads the draw calls with the decorations up and down. Run with --url .../world?xmas=1.
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
const ready = await until(() => window.meta && window.meta.player && window.meta.xmasReady, 120000);
if (!ready) return { noWorld: true, path: location.pathname };
await window.meta.xmasReady;
const X = await until(() => window.meta.xmas, 30000);
if (!X) return { noXmas: true };
await sleep(2500);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const W = window.meta, out = { trees: X.trees, shots: [] };
// the world alone in the pictures (no HUD, no toasts)
document.head.append(Object.assign(document.createElement("style"), { textContent: "* { visibility: hidden !important; } canvas, canvas * { visibility: visible !important; }" }));
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const R = W.engine?.renderer ?? null;
// one whole frame's draw calls and triangles (every pass: shadows, the scene, the bloom)
async function info() {
  if (!R) return null;
  R.info.autoReset = false;
  await frames(2);
  R.info.reset();
  await frames(1);
  const r = { calls: R.info.render.calls, triangles: R.info.render.triangles };
  R.info.autoReset = true;
  return r;
}
await until(() => X.trees.length, 20000);
// a seat `d` × its height off the tree (or `m` metres), `up` × its height over its foot, looking at its middle
async function frame(tr, name, { d = 1.55, m = 0, up = 0.33, a = 0.6, h = 6, look: at = 0.48, ms = 1800, faceStar = false } = {}) {
  const H = tr.H, D = m || H * d, ex = tr.x + Math.sin(a) * D, ez = tr.z + Math.cos(a) * D, ey = tr.y + (m ? h : H * up);
  W.player.place(ex + Math.sin(a) * 3, tr.y + 0.6, ez + Math.cos(a) * 3, a);
  const face = Math.atan2(tr.x - ex, tr.z - ez);
  W.cam.seat(null);
  W.cam.seat({ x: ex, y: ey, z: ez, face });
  const look = Math.atan2(ey - (tr.y + (m ? 6 : H * at)), D);
  const end = performance.now() + ms;
  while (performance.now() < end) {
    W.cam.state.pitch = look;
    W.cam.state.yaw = face + Math.PI;
    await frames(1);
  }
  // (the star turns slowly: for its close-up, wait till its badge faces the camera)
  const stars = faceStar && W.scene.getObjectByName("xmas-stars");
  if (stars) {
    const m = new (await import("three")).Matrix4(), until2 = performance.now() + 20000;
    while (performance.now() < until2) {
      stars.getMatrixAt(X.trees.indexOf(tr), m);
      const e = m.elements, zx = e[8], zz = e[10], l = Math.hypot(zx, zz) || 1;
      if (Math.abs((zx * Math.sin(a) + zz * Math.cos(a)) / l) > 0.97) break;
      await frames(1);
    }
  }
  const r = await info();
  out.shots.push({ name, calls: r?.calls ?? null, tris: r?.triangles ?? null, stream: W.stream?.list?.().filter((e) => /xmas/.test(e.id)).map((e) => `${e.id}:${e.state}`).join(" ") });
  await shot(name);
}
const town = X.trees[0], isle = X.trees[1], plaza = X.trees.find((t) => t.y > 20) ?? X.trees[X.trees.length - 1];
for (const [hour, when] of [[13, "day"], [21.5, "night"]]) {
  W.daynight?.setClock?.({ hour });
  await frames(30);
  await frame(town, `town-${when}`, { a: 2.0 });
  await frame(town, `town-context-${when}`, { m: 48, a: 2.0 });
  await frame(town, `town-close-${when}`, { d: 0.75, up: 0.2, a: 2.6 });
  // the Send star on top, close (from the gondola's height, about)
  await frame(town, `topper-${when}`, { d: 0.42, up: 0.97, a: 2.3, look: 1.03, ms: 2600, faceStar: true });
  await frame(isle, `isle-${when}`, { a: 1.4 });
  if (plaza && plaza !== isle) await frame(plaza, `plaza-${when}`, { a: -0.8 });
}
// far off: the stand-in (stream.js), at dusk
W.daynight?.setClock?.({ hour: 17.2 });
await frame(town, "town-far-dusk", { m: 220, h: 45, a: 2.0, ms: 3000 });
// the draw calls, the decorations up and down, from the town tree's seat
await frame(town, "calls-on", { a: 2.0, ms: 1500 });
const on = (await info())?.calls ?? null;
const decor = W.scene.getObjectByName("xmas-decor");
const was = decor.visible;
const upd = X.update;
X.update = () => {};
decor.visible = false;
await frames(20);
const off = (await info())?.calls ?? null;
decor.visible = was;
X.update = upd;
W.cam.seat(null);
W.daynight?.setClock?.(null);
out.calls = { on, off, extra: on != null && off != null ? on - off : null };
out.stream = W.stream?.list?.().filter((e) => /xmas/.test(e.id));
out.firs = X.firs?.() ?? null;
// what the trees clip: rays out from each one's trunk through its crown (5 heights × 16 ways, to the boughs' reach and
// a little more) and up through it (its axis and 4 points half way out), against everything but the decorations
const { reach } = await import("/js/meta/xmastree.js");
const THREE = await import("three");
const rc = new THREE.Raycaster();
rc.params.Line.threshold = 0.05;
rc.params.Points.threshold = 0;
const skipObj = (o) => {
  for (let p = o; p; p = p.parent) if (/^xmas/.test(p.name)) return true;
  return o.isPoints || o.isSprite || !o.visible;
};
const solids = [];
W.scene.traverse((o) => (o.isMesh || o.isLine) && !skipObj(o) && solids.push(o));
out.clips = [];
const t0 = performance.now();
for (const tr of X.trees) {
  const k = tr.H / 13, hits = new Map();
  const note = (h, why) => {
    const name = [h.object.name, h.object.parent?.name, h.object.parent?.parent?.name].filter(Boolean).join("<") || h.object.type;
    if (!hits.has(name)) hits.set(name, `${why} @${h.distance.toFixed(1)}m`);
  };
  for (const f of [0.15, 0.3, 0.5, 0.7, 0.9]) {
    const y = tr.y + tr.H * f, R = reach(13 * f) * k + 0.4;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      rc.set(new THREE.Vector3(tr.x, y, tr.z), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
      rc.far = R;
      for (const h of rc.intersectObjects(solids, false)) note(h, `side y${f}`);
    }
  }
  for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
    const sp = reach(0) * k;
    rc.set(new THREE.Vector3(tr.x + dx * sp, tr.y + 0.6, tr.z + dz * sp), new THREE.Vector3(0, 1, 0));
    rc.far = tr.H + 2;
    for (const h of rc.intersectObjects(solids, false)) note(h, "up");
  }
  out.clips.push({ at: [tr.x, tr.z], H: tr.H, hits: Object.fromEntries(hits) });
}
out.clipMs = Math.round(performance.now() - t0);
// the per-frame cost of the decorations' update (stream states, twinkle, stars), measured
{
  const t1 = performance.now();
  for (let i = 0; i < 300; i++) X.update(1 / 60, 10 + i / 60, false);
  out.updateMs = +((performance.now() - t1) / 300).toFixed(3);
}
return out;
