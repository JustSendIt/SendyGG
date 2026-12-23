// playtest.mjs steps for dolphins and jet skis (sea/dolphins.js, sea/creatures.js, sea/hud.js): as a guest far out at
// sea, off a jet ski into the water beside it (the pod doesn't come and ask: you're by your ski), the dolphins called
// and helping, E back onto the ski and flat out through where they were, a hard turn each way: never thrown off, no
// dolphin near the hull at the surface, no dolphin among the vehicles, no 🐬 button while you ride, and calling them
// (the Menu's way) never takes you off the ski. Then a wild dolphin at the surface dead ahead of the ski dives clear.
//
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/world --script game/tools/dolphins-jetski-steps.js
//                                --shots DIR --width 1280 --height 800      (and --width 390 --height 844)
//
// Returns { far, offerBySki, pod, ride: { secs, thrown, nearest, inBumps, btnShown, dist }, callOnSki, wild, bad };
// bad lists every failure.
const guest = () => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest|Play as a guest/.test(b.textContent));
await until(() => guest() || window.meta?.player, 30000);
if (!window.meta?.player) guest()?.click(), await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
// (a busy machine's software GL can take minutes: the world first, then the sea and its skis, which load after it)
const inWorld = await until(() => window.meta?.player, 240000);
if (inWorld) await Promise.race([window.meta.seaReady, sleep(180000)]);
const ready = inWorld && (await until(() => window.meta.ocean?.creatures && window.meta.jetskis?.board, 60000));
if (!ready) return { noWorld: true, path: location.pathname, player: Boolean(window.meta?.player), ocean: Boolean(window.meta?.ocean), skis: Boolean(window.meta?.jetskis) };
await sleep(2500);
for (let i = 0; i < 8; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const W = window.meta, PL = W.player, O = W.ocean, SK = W.jetskis, D = O.dolphins, out = { size: `${innerWidth}×${innerHeight}`, bad: [] };
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
const tapKey = async (code) => (key(code), await frames(3), key(code, "keyup"), await frames(2));
const btn = () => document.querySelector(".meta-dolphin-btn");
const btnShown = () => Boolean(btn() && !btn().hidden && btn().offsetParent);
let lastToast = "";
new MutationObserver(() => {
  const t = [...document.querySelectorAll(".toast, .meta-toast, [role=status]")].map((e) => e.textContent).join(" | ");
  if (t) lastToast = t;
}).observe(document.body, { childList: true, subtree: true, characterData: true });

// far out: open deep water well off every island and well inside the world's edge
const c = PL.pos.clone();
let far = null;
for (let r = 160; r < 700 && !far; r += 20)
  for (let a = 0; a < Math.PI * 2 && !far; a += 0.25) {
    const x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r;
    if (O.deep.offAt(x, z) > 120 && O.fieldMin(x, z) > 90 && O.deep.depthAt(x, z) > 30 && (W.landAt?.(x, z) ?? false) === false) far = { x, z, off: Math.round(O.deep.offAt(x, z)), depth: Math.round(O.deep.depthAt(x, z)), yaw: a };
  }
out.far = far;
if (!far) return (out.bad.push("no open deep water found"), out);

// 1. on a jet ski, out there; off it into the water beside it
const k0 = SK.list()[0];
PL.place(k0.x, 0.5, k0.z, 0);
await sleep(500);
SK.board(0);
await frames(4);
Object.assign(SK.hull, { x: far.x, z: far.z, yaw: far.yaw, vx: 0, vz: 0, vy: 0, r: 0 });
await sleep(1500);
if (!SK.riding) out.bad.push("not riding after boarding");
await tapKey("KeyE");
await sleep(800);
out.swimmingBySki = O.swim.swimming;
// 2. by your ski far out: the pod doesn't come and ask
await sleep(7000);
out.offerBySki = D.help.state;
if (D.help.state !== "away") out.bad.push(`the pod came to a swimmer by their ski (${D.help.state})`);
// 3. called, they come and help: one each side of you
D.call();
await until(() => D.help.state === "helping", 15000);
await sleep(1500);
out.pod = { state: D.help.state, creatures: O.creatures.podState, gaps: O.creatures.pod.map((d) => Math.round(Math.hypot(d.x - PL.pos.x, d.z - PL.pos.z) * 10) / 10) };
if (D.help.state !== "helping") out.bad.push("the pod didn't come when called");
await shot("1-pod-helping-by-the-ski");

// 4. E back onto the ski, and flat out through where they were, a hard turn each way
await tapKey("KeyE");
await frames(3);
if (!SK.riding) out.bad.push("E didn't put you back on the ski");
const ride = { secs: 0, thrown: false, why: "", nearest: Infinity, inBumps: 0, btnShown: 0, frames: 0 };
const start = { x: SK.hull?.x ?? 0, z: SK.hull?.z ?? 0 };
const legs = [[3, ["KeyW", "ShiftLeft"]], [2, ["KeyW", "ShiftLeft", "KeyD"]], [2.5, ["KeyW", "ShiftLeft"]], [2, ["KeyW", "ShiftLeft", "KeyA"]], [2, ["KeyW", "ShiftLeft"]]];
const t0 = performance.now();
let shotMid = false;
for (const [secs, keys] of legs) {
  for (const k of keys) key(k);
  const end = performance.now() + secs * 1000;
  while (performance.now() < end) {
    await frames(1);
    ride.frames++;
    if (!SK.riding) {
      ride.thrown = true;
      ride.why = lastToast;
      break;
    }
    if (btnShown()) ride.btnShown++;
    if (W.bumps?.all().some((v) => v.kind === "dolphin")) ride.inBumps++;
    const h = SK.hull;
    // after the first second on board: no pod dolphin near the hull up at the surface
    if (performance.now() - t0 > 1000 && O.creatures.podState !== "away")
      for (const d of O.creatures.pod) if (O.surfaceAt(d.x, d.z) - d.y < 2) ride.nearest = Math.min(ride.nearest, Math.hypot(d.x - h.x, d.z - h.z));
    if (!shotMid && performance.now() - t0 > 1500) (shotMid = true), await shot("2-riding-off-from-the-pod");
  }
  for (const k of keys) key(k, "keyup");
  if (ride.thrown) break;
}
ride.secs = Math.round((performance.now() - t0) / 100) / 10;
ride.dist = SK.hull ? Math.round(Math.hypot(SK.hull.x - start.x, SK.hull.z - start.z)) : null;
ride.nearest = Number.isFinite(ride.nearest) ? Math.round(ride.nearest * 10) / 10 : null;
out.ride = ride;
if (ride.thrown) out.bad.push(`thrown off the ski: ${ride.why}`);
if (ride.inBumps) out.bad.push(`a dolphin was one of the vehicles on ${ride.inBumps} frames`);
if (ride.btnShown) out.bad.push(`the 🐬 button showed on ${ride.btnShown} frames on the ski`);
if (ride.nearest != null && ride.nearest < 4) out.bad.push(`a pod dolphin at the surface ${ride.nearest} m from the hull`);
await shot("3-after-the-ride");

// 5. calling them on the ski (the Menu's way): you stay on, and they don't come
const called = D.call();
await sleep(1200);
out.callOnSki = { returned: called, riding: SK.riding, state: D.help.state, toast: lastToast.slice(0, 120) };
if (!SK.riding) out.bad.push("calling the dolphins took you off the ski");
if (D.help.state === "coming" || D.help.state === "helping") out.bad.push("the pod came to a rider");
await shot("4-called-on-the-ski");

// 6. a wild dolphin at the surface dead ahead of the ski at speed: it dives clear (or gets well off the line)
const wildK = O.creatures.kinds.find((k) => k.sp.id === "dolphin");
const a = wildK?.all.find((d) => O.deep.depthAt(d.x, d.z) > 15 && O.fieldMin(d.x, d.z) > 40);
if (!a || !SK.riding) out.wild = { skipped: !a ? "no wild dolphin out in the deep" : "not riding" };
else {
  const back = 45; // m behind it, heading +x straight at it
  Object.assign(a, { y: O.surfaceAt(a.x, a.z) - 0.6, mode: 0, modeT: 3 });
  Object.assign(SK.hull, { x: a.x - back, z: a.z, yaw: Math.PI / 2, vx: 20, vz: 0, vy: 0, r: 0 });
  key("KeyW");
  key("ShiftLeft");
  let passed = null, leapt = false;
  const end = performance.now() + 6000;
  while (performance.now() < end && SK.riding && !passed) {
    await frames(1);
    if (a.mode === 2) leapt = true;
    const h = SK.hull;
    if (h && h.x >= a.x) passed = { under: Math.round((O.surfaceAt(a.x, a.z) - a.y) * 10) / 10, off: Math.round(Math.abs(a.z - h.z) * 10) / 10 };
  }
  key("KeyW", "keyup");
  key("ShiftLeft", "keyup");
  out.wild = { passed, leapt, riding: SK.riding };
  if (!passed) out.bad.push("the ski never got past the wild dolphin");
  else if (passed.under < 2 && passed.off < 4) out.bad.push(`the wild dolphin was in the ski's way: ${passed.under} m down, ${passed.off} m off`);
  if (leapt) out.bad.push("the wild dolphin leapt in front of the ski");
  await shot("5-past-the-wild-dolphin");
}
out.stillRiding = SK.riding;
return out;
