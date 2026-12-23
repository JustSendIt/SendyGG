// playtest.mjs steps for the Send Spire (peak/): as a guest in the 3D world, walks up to Send Slab's foot, climbs it (aim
// up and reach, chalk, a lead fall the rope catches, back on), hauls up to the summit, BASE jumps off the prow (a
// track, the pull at ~200 m, the canopy flown to the landing zone, a flare at 2 m), then falls out of space through
// re-entry. Every step reads the frame and the state it should be in; shots at each stage.
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
const ready = await until(() => window.meta && window.meta.player && window.meta.skiReady, 120000);
if (!ready) return { noWorld: true, path: location.pathname };
await window.meta.skiReady;
const pk = await until(() => window.metaPeak, 30000);
if (!pk) return { noPeak: true };
await sleep(2500);
// the welcome dialogue takes the keys while it's up: skip it
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const W = window.meta, P = W.player, S = pk.S, ctl = W.controls.state, out = { steps: [] };
const r1 = (v) => Math.round(v * 10) / 10;
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const note = (k, v) => out.steps.push({ k, ...v });
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
const hold = async (ms, fn) => { const end = performance.now() + ms; while (performance.now() < end) { if (fn?.()) return; await frames(1); } };

// 1. the base ledge, by Send Slab
pk.toRoute("send-slab");
await sleep(2500);
note("base", { y: r1(P.pos.y), want: S.base, mode: pk.mode, ground: r1(W.colliders.ground(P.pos.x, P.pos.z, P.pos.y + 1, 2)) });
await shot("1-base-ledge");

// 2. climb: aim up and reach, chalk once, a few metres up
pk.startClimb("send-slab");
await frames(5);
const c = pk.climber;
let reached = 0;
await hold(9000, () => {
  ctl.move = { x: 0, y: 1 };
  if (c.phase === "on") ctl.jump = true;
});
reached = c.hips.y - 0.9 - S.base;
await until(() => c.phase === "on", 3000);
ctl.interact = true;
await frames(3);
const chalking = c.phase;
await hold(1500, () => (ctl.move = { x: 0, y: 1 }));
note("climb", { mode: pk.mode, phase: c.phase, up: r1(reached), clips: c.rope?.clips, chalking, chalk: r1(c.chalk), pump: r1(c.pump), gear: Boolean(W.avatar.root.getObjectByName("peakClimbGear")?.visible), hudOn: Boolean(document.querySelector(".pk-climb.on")) });
await shot("2-climbing");

// 3. let go: the rope catches you; reach to get back on
key("KeyX");
await frames(2);
key("KeyX", "keyup");
const fellFrom = c.hips.y;
await until(() => c.phase === "hang" || c.phase === "off", 8000);
note("fall", { phase: c.phase, fell: r1(fellFrom - c.hips.y), peakN: Math.round(c.rope?.peak ?? 0) });
await shot("3-hanging");
ctl.jump = true;
await frames(3);
note("back on", { phase: c.phase });

// 4. the haul line to the summit
ctl.move = { x: 0, y: 0 };
pk.toExit();
await sleep(2500);
note("summit", { y: r1(P.pos.y), want: S.top, mode: pk.mode });
await shot("4-summit");

// 5. BASE: off the prow, track (W held), pull at ~200 m (Space), fly the canopy (A / D) to the landing zone, flare (Space held)
const down = new Set();
const keyHold = (code, on) => {
  if (on && !down.has(code)) (down.add(code), key(code));
  else if (!on && down.has(code)) (down.delete(code), key(code, "keyup"));
};
pk.startBase();
let pulled = null, opened = null;
const J = pk.jumper;
await hold(40000, () => {
  if (pk.mode !== "base") return true;
  const agl = J.p.y - pk.fieldAt(J.p.x, J.p.z);
  keyHold("KeyW", J.t > 1.2 && J.phase === "freefall");
  if (J.phase === "freefall" && J.t > 3 && agl < 210 && !pulled) (pulled = r1(agl)), keyHold("Space", true);
  else keyHold("Space", false);
  if (J.t > 3 && !out.freefallShot) (out.freefallShot = true), shot("5-freefall");
});
keyHold("KeyW", false);
keyHold("Space", false);
note("freefall", { pulled, mode: pk.mode, phase: J.phase, delay: r1(J.pullAt ? J.pullAt.t : -1), pop: document.querySelector(".pk-pop")?.textContent });
const K = pk.canopy;
let landed = null;
if (K && pk.mode === "canopy") {
  opened = r1(K.p.y - pk.fieldAt(K.p.x, K.p.z));
  await sleep(1500);
  await shot("5b-canopy");
  await hold(150000, () => {
    if (pk.mode !== "canopy") return true;
    const agl = K.p.y - pk.groundBelow(K.p.x, K.p.z);
    const want = Math.atan2(S.lz.x - K.p.x, S.lz.z - K.p.z), dist = Math.hypot(S.lz.x - K.p.x, S.lz.z - K.p.z);
    let d = want + (dist < agl * 2.1 - 25 && agl > 40 ? Math.PI * 0.6 : 0) - K.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const turn = agl < 15 ? 0 : d;
    keyHold("KeyD", turn > 0.15);
    keyHold("KeyA", turn < -0.15);
    keyHold("Space", agl < 2);
    if (agl < 25 && !out.flareShot) (out.flareShot = true), shot("6a-final");
  });
  for (const k of ["KeyA", "KeyD", "Space"]) keyHold(k, false);
  landed = { mode: pk.mode, pop: document.querySelector(".pk-pop")?.textContent, dist: r1(Math.hypot(P.pos.x - S.lz.x, P.pos.z - S.lz.z)) };
}
note("canopy", { opened, landed });
await shot("6-landed");

// 6. a fall from space: in a ball of fire, braked to the float near the ground
ctl.move = { x: 0, y: 0 };
await sleep(3500);
const x = 60, z = 40;
P.state.grounded = false;
P.state.flying = false;
W.snapTo([x, 950, z], 0);
P.vel.set(0, 0, 0);
W.bus.emit("teleport", { reason: "warp", p: P.pos, region: "space" });
await sleep(2600);
note("reentry", { y: r1(P.pos.y), vy: r1(P.vel.y), heat: r1(pk.fire.heatOf("me")), region: W.netRegion?.() ?? null });
await shot("7-reentry");
await until(() => P.grounded, 40000);
note("down", { y: r1(P.pos.y), grounded: P.grounded, vy: r1(P.vel.y) });
return out;
