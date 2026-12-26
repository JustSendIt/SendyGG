// playtest.mjs steps for the Send Spire (peak/): as a guest in the 3D world, walks up to the rock and climbs it (W held,
// a leap, a rest, E to let go), flies into its back on nitro, goes over the top, BASE jumps off the prow (a track, the
// pull at ~200 m, the canopy flown to the landing zone, a flare at 2 m), then falls out of space through re-entry.
// Every step reads the frame and the state it should be in; shots at each stage.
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
const W = window.meta, P = W.player, S = pk.S, out = { steps: [] };
const r1 = (v) => Math.round(v * 10) / 10;
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const note = (k, v) => out.steps.push({ k, ...v });
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
const hold = async (ms, fn) => { const end = performance.now() + ms; while (performance.now() < end) { if (fn?.()) return; await frames(1); } };

const wallNow = () => pk.rock.at(P.pos.x, P.pos.z, P.pos.y + 0.9).w; // m from the rock
const inside = () => S.rhoAt(P.pos.x, P.pos.z, P.pos.y + 0.6) - Math.hypot(P.pos.x - S.center[0], P.pos.z - S.center[1]); // > 0: in it
const face = (dth, r, y) => {
  const th = S.thC + dth, x = S.center[0] + Math.cos(th) * r, z = S.center[1] + Math.sin(th) * r;
  W.snapTo([x, y ?? W.mountainAt(x, z) + 0.2, z], Math.atan2(S.center[0] - x, S.center[1] - z));
  W.cam.snap?.(P);
  W.cam.face?.(Math.atan2(S.center[0] - x, S.center[1] - z) + Math.PI);
};

// 1. from the snow in front, W held: you walk up to the rock and climb it (no key to find, no skis on)
face(0.35, 126);
await sleep(900);
key("KeyW");
await until(() => pk.mode === "climb", 40000);
note("walk in", { mode: pk.mode, y: r1(P.pos.y), wall: r1(wallNow()), ski: P.state.ski | 0 });
await shot("1-grab");

// 2. climb (W), leap (Space), rest (nothing held: the grip comes back)
const from = P.pos.y;
await sleep(6000);
note("climb", { mode: pk.mode, up: r1(P.pos.y - from), grip: r1(pk.flow?.grip), panel: document.querySelector(".pk-climb")?.innerText.replace(/\s+/g, " ") });
await shot("2-climbing");
key("Space");
await frames(5);
note("leap", { phase: pk.flow?.phase });
key("Space", "keyup");
await sleep(900);
key("KeyW", "keyup");
await sleep(1500);
note("rest", { phase: pk.flow?.phase, grip: r1(pk.flow?.grip) });

// 3. E lets go: you come down on your feet, outside the rock
key("KeyE");
await frames(3);
key("KeyE", "keyup");
await until(() => pk.mode === "off" && P.grounded, 15000);
note("let go", { mode: pk.mode, y: r1(P.pos.y), wall: r1(wallNow()) });
await shot("3-let-go");

// 3b. the back of it, flying straight at it on nitro: never inside, and you're climbing where you met it
face(1.6, 200, 300);
await frames(3);
P.fly(true);
key("KeyW");
await frames(3);
key("KeyW", "keyup");
await frames(2);
key("KeyW");
let deepest = -99;
await hold(9000, () => ((deepest = Math.max(deepest, inside())), pk.mode === "climb"));
note("flown at", { mode: pk.mode, deepest: r1(deepest), nitro: P.state.nitroT > 0 });
await shot("3b-flown-at");

// 3c. over the top
if (pk.flow) pk.flow.y = S.top - 6;
await until(() => pk.mode !== "climb", 20000);
key("KeyW", "keyup");
note("over the top", { y: r1(P.pos.y), want: S.top });
await sleep(4000); // (its card)

// 4. the haul line to the summit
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
