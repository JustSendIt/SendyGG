// playtest.mjs steps for the lily pads and their frogs (meta/sea/lilies.js, sea/lilyplan.js): in either world, as a guest
// (or a new game on this machine's practice world), by day.
//   1. a path hopped end to end with real keys (W, and Space off the shore), the camera turned toward the pad it's making
//      for: every pad's bounce, never in the water, ashore on the far island (measured with no pictures, which stall the
//      page's clock)
//   2. the draw calls there, with the lilies drawn and not
//   3. pictures with the HUD hidden: the path from the shore, a frog close up, and a bounce off a pad
// Run with --url .../world?hour=13 or .../playground?hour=13 (&lilypath=<id>), --shots <dir>, at --width 1280 and 390.
const btn = (re) => [...document.querySelectorAll("button,a")].find((b) => re.test(b.textContent));
const first = await until(() => btn(/Explore as a guest|New game/), 30000);
if (/New game/.test(first?.textContent ?? "")) {
  await press(first);
  const name = await until(() => document.querySelector("input.title-input"), 10000);
  if (name) (name.value = "Lily Hopper"), name.dispatchEvent(new Event("input", { bubbles: true }));
  await press(await until(() => btn(/Let's (forge|send it)/), 10000));
} else first?.click();
await sleep(3000);
const want = new URLSearchParams(location.search);
const world = /playground/.test(location.pathname) ? "playground" : "world";
if (location.pathname !== `/${world}`) (await import("/js/nav.js")).go(world, { exact: true });
if (!(await until(() => window.meta?.player && window.metaLilies, 180000))) return { noLilies: true, path: location.pathname };
const W = window.meta, PL = W.player, LI = window.metaLilies;
for (let i = 0; i < 3; i++) {
  const skip = await until(() => btn(/Skip/), i ? 2500 : 9000);
  if (!skip) break;
  skip.click();
  await sleep(1500);
}
await until(() => W.flags?.running && !document.querySelector(".fx-reveal, .modal, .dlg.open:not(.dlg-min)"), 15000);
const { closePanel, panelIsOpen } = await import("/js/meta/menu.js");
for (let i = 0; i < 4 && panelIsOpen(); i++) closePanel(), await sleep(400);
const { closeSheet, isSheetOpen } = await import("/js/engine/hud.js");
for (let i = 0; i < 4 && isSheetOpen(); i++) closeSheet(true), await sleep(400);
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, key: code === "Space" ? " " : code, bubbles: true, cancelable: true }));
const play = () => PL.state.clock;
const waitPlay = async (s, max = 30000) => { const c0 = play(); await until(() => play() - c0 >= s, max); };
const out = { world, layout: W.layout.kind ?? "islands", width: innerWidth, stats: LI.stats(), paths: LI.plan.paths.map((p) => `${p.id} (${p.pads.length})`) };

// --- 1. a path, end to end ------------------------------------------------------------------------------------------------
const P = LI.path(want.get("lilypath"));
out.path = P.id;
const pads = P.pads;
const bounces = [];
let swam = false;
const offB = W.bus.on("padBounce", (e) => bounces.push({ pad: e.pad, v: Math.round(e.v * 10) / 10, held: e.held, x: e.p.x, z: e.p.z }));
const offS = W.bus.on("swimStart", () => (swam = true));
PL.place(P.a.x, P.a.y + 0.05, P.a.z, Math.atan2(pads[0].x - P.a.x, pads[0].z - P.a.z));
await waitPlay(0.6);
const ids = LI.plan.paths.find((p) => p.id === P.id).pads;
const reach = 3.99; // (a walk's bounce: lilyplan.js bounceReach(12.5, 4.6))
let k = 0, aim = 0, picked = 0, done = false, jumped = false, wDown = false;
const t0 = play();
await new Promise((resolve) => {
  const tick = () => {
    const me = PL.pos;
    // the pad it's making for, picked as each bounce throws it up: the furthest a walk's bounce reaches (the shore from
    // the last pad, or a beach's sand from any)
    if (bounces.length !== picked) {
      picked = bounces.length;
      const at = bounces.at(-1);
      k = Math.max(k, ids.indexOf(at.pad) + 1);
      aim = k;
      for (let j = k; j < pads.length; j++) if (Math.hypot(pads[j].x - at.x, pads[j].z - at.z) <= reach + 0.3) aim = j;
      if (aim === pads.length - 1 && Math.hypot(P.b.x - at.x, P.b.z - at.z) <= reach + 1 && (P.b.y < -0.5 || k === pads.length)) aim = pads.length;
    }
    const tg = aim < pads.length ? pads[aim] : P.b;
    const dx = tg.x - me.x, dz = tg.z - me.z, d = Math.hypot(dx, dz);
    W.cam.state.yaw = Math.atan2(-dx, -dz);
    // (W sent only as it changes: a fresh press each frame would be W W, nitro)
    if ((d > 0.3) !== wDown) (wDown = d > 0.3), key("KeyW", wDown ? "keydown" : "keyup");
    if (!jumped && Math.hypot(me.x - P.a.x, me.z - P.a.z) > 0.25) (jumped = true), key("Space"), setTimeout(() => key("Space", "keyup"), 120);
    if (k >= pads.length - 1 && PL.state.grounded && W.layout.regionAt(me.x, me.z) === P.to && me.y > -2.2) (done = true), resolve();
    else if (swam || play() - t0 > 40) resolve();
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
key("KeyW", "keyup");
key("Space", "keyup");
out.hop = { done, swam, at: [PL.pos.x, PL.pos.y, PL.pos.z].map((v) => Math.round(v * 10) / 10), offs: bounces.map((b) => Math.round(Math.hypot(b.x - LI.plan.pads[b.pad].x, b.z - LI.plan.pads[b.pad].z) * 100) / 100), secs: Math.round((play() - t0) * 10) / 10, pads: pads.length, bounced: [...new Set(bounces.map((b) => ids.indexOf(b.pad)).filter((i) => i >= 0))].sort((a, b) => a - b), ashore: W.layout.regionAt(PL.pos.x, PL.pos.z), first: bounces.slice(0, 3) };

// --- 2. the draw calls by the path, with the lilies and without -----------------------------------------------------------
const mid = pads[Math.floor(pads.length / 2)];
PL.place(P.a.x, P.a.y + 0.05, P.a.z, Math.atan2(mid.x - P.a.x, mid.z - P.a.z));
W.cam.state.yaw = Math.atan2(-(mid.x - P.a.x), -(mid.z - P.a.z));
W.cam.state.pitch = 0.28;
await waitPlay(1.2);
const calls = async () => {
  const c = [];
  for (let i = 0; i < 40; i++) await frames(1), c.push(W.stats().frame?.calls ?? 0);
  c.sort((a, b) => a - b);
  return c[c.length >> 1];
};
out.calls = { with: await calls() };
LI.shown = false;
out.calls.without = await calls();
LI.shown = true;
out.calls.lilies = out.calls.with - out.calls.without;

// --- 3. pictures: the path, a frog, a bounce --------------------------------------------------------------------------------
document.documentElement.classList.add("ui-off");
const S = W.cam.state;
const look = (yaw, pitch, dist) => ((S.yaw = yaw), (S.pitch = pitch), (S.dist = S.distNow = dist));
look(Math.atan2(-(mid.x - P.a.x), -(mid.z - P.a.z)) + 0.35, 0.32, 11);
await waitPlay(0.8);
await shot(`${world}-path-${innerWidth}`);
// a frog close up: the nearest sitting one, the camera seated a couple of metres off it (you well back on the shore)
const fr = LI.frogs().filter((f) => f.mode === "sit").sort((a, b) => Math.hypot(a.x - P.a.x, a.z - P.a.z) - Math.hypot(b.x - P.a.x, b.z - P.a.z))[0];
if (fr) {
  S.view = "third";
  W.cam.seat({ x: fr.x, y: fr.y + 0.3, z: fr.z, face: 0, mid: { x: fr.x, y: fr.y + 0.15, z: fr.z } });
  look(Math.atan2(-(fr.x - P.a.x), -(fr.z - P.a.z)) + Math.PI + 0.6, 0.3, 2.4);
  await waitPlay(0.4);
  await shot(`${world}-frog-${innerWidth}`);
  W.cam.seat(null);
  out.frogShot = { x: Math.round(fr.x), z: Math.round(fr.z) };
}
// a cluster of small pads with water lilies in flower: the one nearest the path's start
const near = LI.plan.groups.filter((g) => g.id.startsWith("cluster") && g.pads.some((i) => LI.plan.pads[i].flower));
const cl = near.map((g) => {
  const ps = g.pads.map((i) => LI.plan.pads[i]);
  return { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, z: ps.reduce((s, p) => s + p.z, 0) / ps.length };
}).sort((a, b) => Math.hypot(a.x - P.a.x, a.z - P.a.z) - Math.hypot(b.x - P.a.x, b.z - P.a.z))[0];
if (cl) {
  S.view = "third";
  W.cam.seat({ x: cl.x, y: -1.5, z: cl.z, face: 0, mid: { x: cl.x, y: -2, z: cl.z } });
  look(0.8, 0.5, 9);
  await waitPlay(0.4);
  await shot(`${world}-lilies-${innerWidth}`);
  W.cam.seat(null);
}
// a bounce: dropped onto a pad mid-path, photographed as it throws you up (the pad dipping, a ring on the water)
const pb = pads[1];
const nb = bounces.length;
PL.fly(true);
PL.place(pb.x, pb.top + 4, pb.z, 0, true);
PL.fly(false);
look(Math.atan2(-(pb.x - P.a.x), -(pb.z - P.a.z)) + 1.1, 0.12, 7.5);
await until(() => bounces.length > nb, 15000);
await waitPlay(0.12);
await shot(`${world}-bounce-${innerWidth}`);
await waitPlay(0.5);
out.bounce = bounces.slice(nb, nb + 2);
out.after = LI.stats();
document.documentElement.classList.remove("ui-off");
offB();
offS();
return out;
