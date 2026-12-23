// playtest.mjs steps for Sendy Universe's weather (meta/weather/): as a guest in the 3D world, reads the real weather the
// server looked up (or the game's own cycle), then forces each kind in turn (meta.weather.force) and for each: frames a
// low cloud with the follow camera, the sun behind it (the sky, the clouds, the rain or snow), drops you onto it and photographs the bounce's
// quirk, and measures how high the bounce went against a plain one. Run with --url .../world --shots <dir>.
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
const ready = await until(() => window.meta?.player && window.meta.skyReady, 180000);
if (!ready) return { noWorld: true, path: location.pathname };
await window.meta.skyReady;
const W = window.meta;
const WX = await until(() => W.weather, 30000);
if (!WX) return { noWeather: true };
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
// the real weather (or the cycle): the server's answer has had a few seconds
await until(() => WX.now && WX.now.src !== "game", 12000);
const out = { real: WX.now, types: {} };
document.head.append(Object.assign(document.createElement("style"), { textContent: "* { visibility: hidden !important; } canvas, canvas * { visibility: visible !important; }" }));
W.daynight.setClock({ hour: 14 });
const bounces = [];
W.bus.on("cloudBounce", (e) => bounces.push({ v: e.v, fallH: e.fallH, top: e.top, at: performance.now() }));
const drop = (x, y, z) => {
  W.player.fly(true);
  W.player.place(x, y, z, 0, true);
  W.player.fly(false);
  W.player.state.floating = false; // (a plain fall, not the long fall's float: onto the cloud in a second)
};
// game time (the player's own clock): headless frames are slow, so waits go by it, not the wall's
const play = () => W.player.state.clock;
const waitPlay = async (s, max = 30000) => { const c0 = play(); await until(() => play() - c0 >= s, max); };
// a low cloud near the middle, fully in
function cloud() {
  const L = W.clouds.list().filter((c) => c.layer === "low" && c.k > 0.95);
  L.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  return L[0];
}
// the follow camera, 16 m off, a little above, the sun behind it (lit clouds), you in the middle
function aim(pitch = 0.1, dist = 16, turn = 0) {
  W.cam.seat(null);
  const sd = W.daynight.state.sunDir;
  W.cam.state.yaw = Math.atan2(sd.x, sd.z) + turn;
  W.cam.state.pitch = pitch;
  W.cam.state.dist = W.cam.state.distNow = dist;
}
// a plain bounce first (clear sky, and the quirk's push compared with it): from 20 m
const DELAY = { zap: 90, splash: 520, sprinkle: 420, flurry: 1900, mist: 700, gust: 450, sunbeam: 350, thermal: 1300, cloudlets: 600, pillow: 140, rainbow: 900 };
async function run(type) {
  WX.force(type);
  await sleep(3200);
  const c = cloud();
  const top = W.clouds.topAt(c.id, c.x, c.z);
  // the sky: you over the cloud, falling onto it, the camera looking a little up past you
  drop(c.x, top + 20, c.z);
  const n0 = bounces.length;
  aim(-0.05, 16, 0.9);
  await frames(12);
  await shot(`${type}-sky`);
  aim(0.22, 14, 0.9);
  // (keep over the cloud's middle as it drifts, until the bounce)
  const hit = await until(() => {
    if (bounces.length > n0) return true;
    const cc = W.clouds.list().find((q) => q.id === c.id);
    if (cc && W.player.pos.y > top - 1) (W.player.pos.x = cc.x), (W.player.pos.z = cc.z);
    return false;
  }, 30000);
  const q = WX.stats().quirks;
  await waitPlay((DELAY[q?.last] ?? 300) / 1000);
  await shot(`${type}-bounce`);
  // how high it went, and the effects running
  let peak = W.player.pos.y;
  const t0 = play();
  const seen = { ghost: false, float: false, hang: false, gust: false, trail: "" };
  while (play() - t0 < 2.6) {
    peak = Math.max(peak, W.player.pos.y);
    const s = WX.stats().quirks;
    for (const k of ["ghost", "float", "hang", "gust"]) seen[k] ||= s[k];
    seen.trail ||= s.trail;
    await frames(1);
  }
  const b = bounces[n0];
  const draw = WX.stats().draw;
  out.types[type] = { quirk: WX.stats().quirks?.last ?? null, fair: WX.stats().quirks?.fair, bounced: Boolean(hit), v: b && Math.round(b.v * 10) / 10, climbed: b && Math.round((peak - b.top) * 10) / 10, plain: b && Math.round(((b.v * b.v) / 52) * 10) / 10, seen, look: WX.stats().look, draw: { rain: draw.rain, snow: draw.snow, bolts: draw.bolts, bows: draw.bows } };
  W.player.fly(true); // (off the bounces: flying passes through the clouds)
  await sleep(300);
}
for (const t of ["clear", "partly", "overcast", "drizzle", "rain", "storm", "snow", "fog", "windy", "hot", "rainbow"]) await run(t);
// a strike on purpose, under the storm, for its picture
WX.force("storm");
await sleep(2500);
const c = cloud();
aim(-0.12, 16, 0.9);
await frames(10);
// a bolt 220 m ahead of the camera
const cd = W.camera.getWorldDirection(new (await import("three")).Vector3());
const ahead = () => ({ x: W.camera.position.x + cd.x * 220, z: W.camera.position.z + cd.z * 220 });
WX.strike(ahead());
await frames(2);
await shot("storm-bolt");
// at night, a storm
W.daynight.setClock({ hour: 22 });
await sleep(1500);
aim(-0.1, 16, 0.4);
await frames(10);
W.camera.getWorldDirection(cd);
WX.strike(ahead());
await frames(2);
await shot("storm-night");
// the settings: off is the game's own cycle
W.daynight.setClock(null);
WX.force(null);
P_settings: {
  const { P } = await import("/js/state.js");
  P.settings.weatherLocal = false;
  dispatchEvent(new Event("meta:weather"));
  await sleep(1500);
  out.off = WX.now?.src;
  P.settings.weatherLocal = true;
  dispatchEvent(new Event("meta:weather"));
  await sleep(4000);
  out.backOn = WX.now?.src;
}
out.stats = WX.stats();
return out;
