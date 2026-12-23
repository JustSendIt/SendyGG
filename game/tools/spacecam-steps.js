// playtest.mjs steps for the camera through a trip to space and back (camera.js, peak/index.js): in each view (Free,
// Third person, First person), as a guest: Send Town's launch pad (the countdown, the blast to 720 m), flying up
// there (boost, then nitro), the fall back in the ball of fire and the landing; rocket flight climbing under your own
// thrust, and the start of the way down; the Send Spire's BASE jump (the summit,
// freefall, the canopy, the landing); the Holo Moon (warped into the club, then a fall from beside the moon).
// Every frame it projects the Sendling's middle onto the screen: in Free it must stay near the middle, in Third person
// near the middle (it sits a little left of the crosshair by design), in First person the lens must be at the eyes;
// never off the screen, never far away, and never jumping from one frame to the next. Every 0.25 s a frame's
// brightness is read (an all-black frame fails, as reentry-steps.js does). Returns { stats, bad } per view/phase.
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world" + location.search);
const ready = await until(() => window.meta && window.meta.player && window.meta.skiReady, 120000);
if (!ready) return { noWorld: true, path: location.pathname };
await window.meta.skiReady;
await window.meta.skyReady;
const pk = await until(() => window.metaPeak, 30000);
if (!pk) return { noPeak: true };
await sleep(2500);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll("button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const { P: PS } = await import("/js/state.js");
const W = window.meta, P = W.player, E = W.engine, cam = W.camera, gl = E.renderer.getContext();
const V3 = cam.position.constructor;
const body = new V3(), ndc = new V3(), eyeP = new V3();
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
let lost = 0;
E.renderer.domElement.addEventListener("webglcontextlost", () => lost++);
const px = new Uint8Array(4);
const lit = () => {
  E.render(0);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  let dark = 0, n = 0;
  for (let i = 1; i < 8; i++)
    for (let j = 1; j < 6; j++) {
      gl.readPixels(Math.floor((w * i) / 8), Math.floor((h * j) / 6), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if ((px[0] + px[1] + px[2]) / 3 < 3) dark++;
      n++;
    }
  return dark === n;
};

// --- every frame: where the Sendling is on the screen -------------------------------------------------------------------
const stats = {}, bad = [];
let phase = null, cutAt = 0, last = null, litAt = 0, running = true;
const cut = () => (W.cam.snap(P), (cutAt = performance.now()), (last = null)); // (snapTo moves you, not the camera)
const seen = {};
const fail = (o) => (seen[o.view + o.phase] = (seen[o.view + o.phase] ?? 0) + 1) <= 6 && bad.push(o); // (the first few of each view and phase)
function frame() {
  if (!running) return;
  requestAnimationFrame(frame);
  const now = performance.now();
  if (!phase || W.flags?.warping || now - cutAt < 400) return;
  const m = W.cam.mode, k = `${m} · ${phase}`;
  const st = (stats[k] ??= { n: 0, x: 0, y: 0, far: 0, step: 0, v: 0, eye: 0, bad: 0 });
  cam.updateMatrixWorld();
  body.set(P.pos.x, P.pos.y + 0.9, P.pos.z);
  const cz = ndc.copy(body).applyMatrix4(cam.matrixWorldInverse).z;
  ndc.copy(body).project(cam);
  const d = cam.position.distanceTo(body);
  // how far the view's focus trails you: Free looks at a point 1.35 m over your feet (and up to 1.2 m ahead), Third
  // person pivots 1.7 m over them (the re-entry view looks right at you, so nothing trails there)
  const F = W.cam.state.focus, lag = heat() > 0.05 ? 0 : m === "free" ? Math.max(0, Math.hypot(F.x - P.pos.x, F.y - P.pos.y - 1.35, F.z - P.pos.z) - 1.2) : Math.abs(F.y - P.pos.y - 1.7);
  st.n++;
  st.lag = Math.max(st.lag ?? 0, r1(lag));
  st.v = Math.max(st.v, Math.round(P.vel.length()));
  let why = null;
  if (m === "first") {
    eyeP.set(P.pos.x, P.pos.y + 1.55, P.pos.z);
    const e = cam.position.distanceTo(eyeP);
    st.eye = Math.max(st.eye, r2(e));
    if (!(e < 0.6)) why = `the lens is ${r1(e)} m from the eyes`;
  } else {
    st.x = Math.max(st.x, r2(Math.abs(ndc.x)));
    st.y = Math.max(st.y, r2(Math.abs(ndc.y)));
    st.far = Math.max(st.far, r1(d));
    if (last && last.k === k) st.step = Math.max(st.step, r2(Math.hypot(ndc.x - last.x, ndc.y - last.y)));
    if (!(cz < 0) || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) why = "off the screen";
    else if (Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) > (m === "free" ? 0.35 : 0.5) && lag > 1.5) why = `off the middle (${r1(lag)} m behind)`;
    else if (d > 40) why = `${Math.round(d)} m away`;
    else if (last && last.k === k && Math.hypot(ndc.x - last.x, ndc.y - last.y) > 0.25) why = "a jump";
    last = { k, x: ndc.x, y: ndc.y };
  }
  if (now - litAt > 250) {
    litAt = now;
    if (lit()) why = (why ? why + ", " : "") + "a black frame";
    if (lost || gl.isContextLost()) why = (why ? why + ", " : "") + "webgl context lost";
  }
  if (why) {
    st.bad++;
    fail({ view: m, phase, why, x: r2(ndc.x), y: r2(ndc.y), d: r1(d), alt: r1(P.pos.y), vy: r1(P.vel.y) });
  }
}
requestAnimationFrame(frame);

// --- the trips -------------------------------------------------------------------------------------------------------------
const heat = () => pk.fire.heatOf("me");
const fallPhase = () => (heat() > 0.05 ? "re-entry" : "falling");
const down = () => P.grounded || P.state.swim || P.pos.y < 2;
async function fallToGround(ms = 60000) {
  const t0 = performance.now();
  while (!down() && performance.now() - t0 < ms) {
    phase = fallPhase();
    await sleep(50);
  }
  phase = "landing";
  await sleep(1500);
  phase = null;
}
async function home() {
  // on foot on Send Town's ground (a landing on the field's snow puts skis on: off again)
  phase = null;
  for (let i = 0; i < 4; i++) {
    pk.stopSki?.();
    W.snapTo([12, 2, -4], 0);
    cut();
    await sleep(700);
    if (!P.state.ski && !P.state.swim && !P.state.mount) break;
  }
}

async function padTrip() {
  // walk on to Send Town's pad from beside it (a countdown starts as you step on), wait out 3… 2… 1…
  await home();
  W.snapTo([-12 + 7, 2, -0.5], Math.PI / 2);
  cut();
  await sleep(700);
  P.walkTo(-12, -0.5);
  phase = "on the pad";
  const went = await until(() => P.state.flying && P.vel.y > 20, 12000);
  if (!went) return fail({ phase: "pad", why: "no launch" });
  phase = "launch";
  await until(() => !(P.vel.y > 15), 20000);
  // up there: flying east on nitro (W W), then back west boosting (Shift), so the way down is onto the island
  phase = "flying in space";
  W.cam.face(-Math.PI / 2);
  key("ShiftLeft");
  key("KeyW");
  await sleep(60);
  key("KeyW", "keyup");
  await sleep(60);
  key("KeyW");
  await sleep(1500);
  key("KeyW", "keyup");
  W.cam.face(Math.PI / 2);
  key("KeyW");
  await sleep(1500);
  key("KeyW", "keyup");
  key("ShiftLeft", "keyup");
  await sleep(800);
  // and back down: flight off (as a double-tap of Space would), the fall in the ball of fire
  P.fly(false);
  await fallToGround();
}

async function rocketTrip() {
  // rocket flight going high under your own thrust: flight on, Space held (the climb, faster in the thin air), forward
  // with Shift; then flight off and the first seconds of the way down
  await home();
  P.fly(true);
  phase = "rocket flight up";
  key("Space");
  key("KeyW");
  key("ShiftLeft");
  await sleep(6000);
  key("Space", "keyup");
  key("KeyW", "keyup");
  key("ShiftLeft", "keyup");
  P.fly(false);
  const t0 = performance.now();
  while (!down() && performance.now() - t0 < 6000) {
    phase = fallPhase();
    await sleep(50);
  }
  phase = null;
}

async function baseTrip() {
  await home();
  pk.toExit();
  cut();
  await sleep(2500);
  phase = "summit";
  await sleep(1000);
  pk.startBase();
  cut();
  const J = pk.jumper;
  let pulled = false;
  const t0 = performance.now();
  while (pk.mode === "base" && performance.now() - t0 < 40000) {
    phase = J.phase === "freefall" ? "BASE freefall" : "BASE opening";
    const agl = J.p.y - pk.fieldAt(J.p.x, J.p.z);
    if (J.t > 1.2 && J.phase === "freefall") key("KeyW");
    if (J.phase === "freefall" && J.t > 3 && agl < 210 && !pulled) (pulled = true), key("KeyW", "keyup"), key("Space");
    await sleep(50);
  }
  key("KeyW", "keyup");
  key("Space", "keyup");
  const t1 = performance.now();
  while (pk.mode === "canopy" && performance.now() - t1 < 45000) {
    phase = "canopy";
    await sleep(50);
  }
  phase = "landing";
  await sleep(1500);
  phase = null;
}

async function moonTrip() {
  await home();
  W.warp({ moon: true }, { instant: true });
  const inside = await until(() => W.space?.inClub?.(), 15000);
  cut();
  await sleep(800);
  phase = inside ? "in the Holo Moon" : "warping to the moon";
  await sleep(2500);
  // off the moon's side, back down
  const c = W.space.center;
  phase = null;
  P.state.grounded = false;
  W.snapTo([c.x + 210, c.y - 40, c.z], 0);
  P.vel.set(0, 0, 0);
  W.bus.emit("teleport", { reason: "warp", p: P.pos, region: "space" });
  cut();
  await sleep(300);
  await fallToGround();
}

const only = new URLSearchParams(location.search).get("views");
const views = only ? only.split(",") : ["third", "shoulder", "first"];
for (const v of views) {
  PS.settings.view = v;
  cut();
  await sleep(600);
  await padTrip();
  await rocketTrip();
  await baseTrip();
  await moonTrip();
}
running = false;
phase = null;
return { level: E.level ?? null, quality: new URLSearchParams(location.search).get("quality") ?? "auto", stats, bad };
