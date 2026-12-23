// playtest.mjs steps for running into the Christmas trees (meta/xmastree.js): as a guest in the 3D world (?xmas=1), with
// real keys (W, Shift to run) and the follow camera.
//   1. measured (no pictures, which stall the page's clock): a run and a walk through an island's fir past its trunk and
//      out the other side, every frame logged (in its boughs, the parting spring, its shakes, the see-through, the snow),
//      then the spring back; a run into the ordinary tree nearest it (its trunk), its shakes
//   2. pictures: in the fir (you stopped among the boughs, the see-through), out again (springing back), the ordinary tree
//      bumped, and a seat framing both while each shakes
//   3. still solid: the trunk (you can't stand in it), a present (you stand on it or walk round)
// Run with --url .../world?xmas=1 (&gfx=low for the low tier; --phone, or --width 390, for a phone).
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
const W = window.meta, PL = W.player, T = window.metaTrees;
if (new URLSearchParams(location.search).get("gfx") === "low") W.engine.setQuality?.("low");
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, key: code === "KeyW" ? "w" : code === "ShiftLeft" ? "Shift" : code, bubbles: true }));
const keys = (on, run = true) => (run && key("ShiftLeft", on ? "keydown" : "keyup"), key("KeyW", on ? "keydown" : "keyup"));
// the world alone in the pictures (no HUD, no toasts)
document.head.append(Object.assign(document.createElement("style"), { textContent: "* { visibility: hidden !important; } canvas, canvas * { visibility: visible !important; }" }));
await until(() => X.trees.length && X.firsApi?.(), 20000);
const F = X.firsApi();
const out = { tier: W.engine.tier, phone: matchMedia("(pointer: coarse)").matches, trees: X.trees.length, shots: [] };
// (no two trees near enough that one could have been placed differently by the other's spread: placement as before)
let minGap = Infinity;
for (const a of X.trees) for (const b of X.trees) if (a !== b) minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z));
out.minGap = +minGap.toFixed(1);

// an island fir with an ordinary tree (a tree or a pine, not a bush) near it
let pick = null;
for (const [i, t] of F.trees.entries()) {
  if (t.y > 5) continue; // (not a ski plaza)
  const near = T.near(t.x, t.z, null, 30).filter((o) => o.kind !== "bush" && o.d > t.H * 0.35 + 3 && o.d < 28);
  if (near.length && (!pick || near[0].d < pick.o.d)) pick = { i, t, o: near[0] };
}
if (!pick) return { ...out, noPair: true };
const tr = pick.t, oak = pick.o;
out.pair = { fir: { x: tr.x, z: tr.z, H: tr.H }, tree: { x: +oak.x.toFixed(1), z: +oak.z.toFixed(1), sp: oak.sp, d: +oak.d.toFixed(1) } };

// stands `d` m off (x, z) (on the side `from` points to), `side` m off the line through it, facing along the line
async function standOff(x, z, { from = 0.6, d = 9, side = 0.8 } = {}) {
  const ux = Math.sin(from), uz = Math.cos(from), ox = Math.cos(from) * side, oz = -Math.sin(from) * side;
  const sx = x + ux * d + ox, sz = z + uz * d + oz, yaw = Math.atan2(-ux, -uz);
  PL.place(sx, tr.y + 0.3, sz, yaw);
  W.cam.seat?.(null);
  W.cam.face?.(yaw + Math.PI);
  await sleep(1000);
}
const firNow = () => {
  const s = F.stats(), p = F.parting(tr), c = W.camera.position;
  return { in: F.inside(tr, PL.pos.x, PL.pos.y, PL.pos.z), S: p.S, shakes: s.shakes, puffs: s.puffs, see: s.see, moving: s.moving, camIn: F.inside(tr, c.x, c.y - 0.875, c.z, 0.4), view: W.cam.view };
};
// a picture of what's on screen now (a few frames first: a busy machine's compositor runs behind the page)
const snap = async (name) => (await frames(8), await shot(name), out.shots.push(name));
// 1. measured: runs at the fir, every frame
async function measure(run, ms) {
  await standOff(tr.x, tr.z, { from: run ? 0.6 : 2.2, side: 0.9 });
  const s0 = F.stats(), rows = [];
  keys(true, run);
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    await frames(1);
    const f = firNow();
    rows.push({ t: (performance.now() - t0) / 1000, d: Math.hypot(PL.pos.x - tr.x, PL.pos.z - tr.z), sp: Math.hypot(PL.vel.x, PL.vel.z), ...f });
    const near = f.in || F.inside(tr, PL.pos.x, PL.pos.y, PL.pos.z, 0.6) || f.camIn;
    if (near && f.see < 0.95 && rows.filter((r) => r.in || r.camIn).length > 8) (seeGaps ??= []).length < 12 && seeGaps.push({ t: +rows.at(-1).t.toFixed(2), d: +rows.at(-1).d.toFixed(2), in: f.in, camIn: f.camIn, see: f.see, view: f.view });
  }
  keys(false, run);
  const back = [];
  for (let i = 0; i < 150; i++) await frames(1), back.push(F.parting(tr).S);
  const inn = rows.filter((r) => r.in), s1 = F.stats();
  return {
    frames: rows.length,
    framesIn: inn.length,
    secondsIn: inn.length ? +(inn.at(-1).t - inn[0].t).toFixed(2) : 0,
    closest: +Math.min(...rows.map((r) => r.d)).toFixed(2),
    out: +rows.at(-1).d.toFixed(1),
    speedIn: inn.length ? +Math.max(...inn.map((r) => r.sp)).toFixed(1) : 0,
    openMax: Math.max(...rows.map((r) => r.S)),
    seeMax: Math.max(...rows.map((r) => r.see)),
    shakes: s1.shakes - s0.shakes,
    puffs: s1.puffs - s0.puffs,
    springBack: { min: +Math.min(...back).toFixed(3), settledAt: back.findIndex((v, i) => i > 3 && v === 0 && back.slice(i).every((w) => w === 0)) },
    fps: +(rows.length / (ms / 1000)).toFixed(1),
  };
}
let seeGaps = null;
out.firRun = await measure(true, 3000);
out.firWalk = await measure(false, 4500);
out.seeGaps = seeGaps;
// the ordinary tree: straight at its trunk
{
  await standOff(oak.x, oak.z, { from: 1.3, d: 7, side: 0 });
  const s0 = T.stats().shakes;
  keys(true);
  const t0 = performance.now();
  let closest = Infinity;
  while (performance.now() - t0 < 1500) await frames(1), (closest = Math.min(closest, Math.hypot(PL.pos.x - oak.x, PL.pos.z - oak.z)));
  keys(false);
  out.treeRun = { shakes: T.stats().shakes - s0, closest: +closest.toFixed(2) };
}

// 2. pictures. In the fir: run in, let go among the boughs, look; then out again and a frame as it springs back
async function photoIn(name, from) {
  await standOff(tr.x, tr.z, { from, side: 0.9, d: 8 });
  await snap(`${name}-0-before`);
  keys(true);
  await until(() => Math.hypot(PL.pos.x - tr.x, PL.pos.z - tr.z) < 1.9, 4000);
  keys(false);
  await sleep(250);
  out[name] = { inside: firNow() };
  await snap(`${name}-1-inside`);
  keys(true);
  await until(() => !F.inside(tr, PL.pos.x, PL.pos.y, PL.pos.z), 4000);
  keys(false);
  out[name].leaving = firNow();
  await snap(`${name}-2-leaving`);
}
await photoIn("fir", 0.6);
// the ordinary tree bumped
{
  await standOff(oak.x, oak.z, { from: 1.3, d: 6, side: 0 });
  const s0 = T.stats().shakes;
  keys(true);
  await until(() => T.stats().shakes > s0, 3000);
  keys(false);
  await snap("tree-1-bumped");
}
// both from a seat, side on: you run into the fir as the ordinary tree is poked; a few frames
{
  const mx = (tr.x + oak.x) / 2, mz = (tr.z + oak.z) / 2, dx = oak.x - tr.x, dz = oak.z - tr.z, L = Math.hypot(dx, dz);
  let best = null;
  for (const sgn of [1, -1]) {
    const nx = (-dz / L) * sgn, nz = (dx / L) * sgn, D = Math.max(11, L * 1.1);
    const ex = mx + nx * D, ez = mz + nz * D;
    const crowd = T.near(ex, ez, null, 1)[0]?.d ?? 99; // (not with a tree in the lens)
    if (!best || crowd > best.crowd) best = { ex, ez, nx, nz, crowd, D };
  }
  const { ex, ez, nx, nz, D } = best, face = Math.atan2(mx - ex, mz - ez), look = Math.atan2(4 - 4.5, D);
  const sx = tr.x + nx * 6, sz = tr.z + nz * 6;
  PL.place(sx, tr.y + 0.3, sz, Math.atan2(tr.x - sx, tr.z - sz));
  W.cam.seat({ x: ex, y: tr.y + 4, z: ez, face });
  const hold = async (n) => { for (let i = 0; i < n; i++) (W.cam.state.pitch = look), (W.cam.state.yaw = face + Math.PI), await frames(1); };
  await hold(30);
  await shot("both-0"), out.shots.push("both-0");
  keys(true);
  let poked = false;
  const t0 = performance.now();
  while (performance.now() - t0 < 3000 && !poked) {
    await hold(1);
    if (F.inside(tr, PL.pos.x, PL.pos.y, PL.pos.z)) (poked = true), T.poke(oak.x, oak.z, 1);
  }
  await hold(4);
  keys(false);
  for (let k = 1; k <= 3; k++) await shot(`both-${k}`), out.shots.push(`both-${k}`), await hold(3);
  W.cam.seat(null);
}

// 3. still solid: the trunk, a present
{
  PL.place(tr.x + 0.05, tr.y + 0.3, tr.z + 0.05, 0);
  await sleep(600);
  out.pushedOutOfTrunk = +Math.hypot(PL.pos.x - tr.x, PL.pos.z - tr.z).toFixed(2);
  const g = tr.gifts?.[0];
  if (g) {
    PL.place(g.x + 0.02, tr.y + 0.2, g.z + 0.02, 0);
    await sleep(600);
    out.gift = { r: +g.r.toFixed(2), top: +g.top.toFixed(2), off: +Math.hypot(PL.pos.x - g.x, PL.pos.z - g.z).toFixed(2), y: +(PL.pos.y - tr.y).toFixed(2) };
  }
}
out.firs = F.stats();
return out;
