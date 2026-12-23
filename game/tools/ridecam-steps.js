// playtest.mjs steps for the riding view's re-centre (meta/ridecam.js): as a guest in the 3D world, on foot (it must stay
// put), on a Send Mountain Bike (Third person with a finger, First person, Third person pedalling, the setting off) and in a car on the
// Send Sky Circuit (Third person with the mouse). Each look turns the view 90° left with a real drag on the canvas, lets
// go, then reads the view every frame: how far off straight ahead at 1, 2 and 2.5 s, and any swing past it.
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
const ready = await until(() => window.meta && window.meta.player && window.meta.skiReady, 120000);
if (!ready) return { noWorld: true, path: location.pathname };
await window.meta.skiReady;
await window.meta.circuitReady;
await sleep(2500);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const W = window.meta, PL = W.player, { P } = await import("/js/state.js");
const out = { looks: [] };
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const deg = (r) => Math.round((r * 1800) / Math.PI) / 10;
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, key: code === "KeyW" ? "w" : code, bubbles: true }));
const cv = document.querySelector(".meta-host canvas") ?? W.engine.renderer?.domElement;
// the way the view should centre on: the ride's travel when it moves, the way it points when still
const way = () => (Math.hypot(PL.vel.x, PL.vel.z) > 3 ? Math.atan2(PL.vel.x, PL.vel.z) : PL.state.yaw);
const off = () => wrap(W.cam.yaw - (way() + Math.PI));

// a drag of the view on the canvas: px to the left (a finger or the mouse), over ~1/3 s
async function dragLeft(px, pointerType) {
  const r = cv.getBoundingClientRect();
  let x = r.left + r.width * 0.6, y = r.top + r.height * 0.5;
  const ev = (type) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 41, pointerType, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true }));
  ev("pointerdown");
  for (let i = 0; i < 20; i++) {
    x -= px / 20;
    ev("pointermove");
    await frames(1);
  }
  await frames(6); // a finger held still a moment: the view waits for it
  ev("pointerup");
}
// 90° left is 253 px (camera.js: 0.0062 rad a pixel); then the view, every frame for 3 s
async function lookAndRead(name, pointerType) {
  await frames(20);
  await dragLeft(Math.PI / 2 / 0.0062, pointerType);
  const t0 = performance.now(), rows = [];
  while (performance.now() - t0 < 3000) {
    await frames(1);
    rows.push([(performance.now() - t0) / 1000, off()]);
  }
  const at = (s) => rows.find(([t]) => t >= s)?.[1] ?? null;
  let back = 0, past = 0;
  for (let i = 1; i < rows.length; i++) {
    back = Math.max(back, rows[i][1] - rows[i - 1][1]); // turning away from home again (radians in a frame)
    past = Math.min(past, rows[i][1]); // past straight ahead (to the right)
  }
  const row = { name, view: P.settings.view, mount: PL.state.mount, start: deg(rows[0][1]), at1: deg(at(1)), at2: deg(at(2)), at2_5: deg(at(2.5)), swingPast: deg(past), turnedAway: deg(back), fps: Math.round(rows.length / 3) };
  out.looks.push(row);
  return row;
}
const setView = async (v) => {
  P.settings.view = v;
  await frames(5);
};

// 1. on foot, Third person: a look stays where it was put
await setView("shoulder");
await frames(30);
const y0 = W.cam.yaw;
await dragLeft(Math.PI / 2 / 0.0062, "touch");
const looked = W.cam.yaw;
await sleep(2500);
out.onFoot = { mount: PL.state.mount, turned: deg(wrap(looked - y0)), drift: deg(wrap(W.cam.yaw - looked)) };

// 2. a Send Mountain Bike, standing: Third person with a finger, First person with a finger
const bikes = await until(() => W.bikes?.list?.().length && W.bikes, 20000);
if (!bikes) return { ...out, noBikes: true };
bikes.board(0);
await until(() => PL.state.mount === "bike", 5000);
await sleep(3000); // (on, the view eases round from where you looked on foot)
await lookAndRead("bike third (touch)", "touch");
await shot("ridecam-bike-third");
await setView("first");
await lookAndRead("bike first (touch)", "touch");
await shot("ridecam-bike-first");
// pedalling straight on, Third person
await setView("shoulder");
key("KeyW");
await sleep(1500);
await lookAndRead("bike third, pedalling (touch)", "touch");
key("KeyW", "keyup");
await sleep(2500);

// Settings off: the look stays where it was put
P.settings.rideCentre = false;
await frames(10);
const a = off();
await dragLeft(Math.PI / 2 / 0.0062, "touch");
const b = off();
await sleep(2500);
out.settingOff = { mount: PL.state.mount, looked: deg(b - a), drift: deg(off() - b) };
P.settings.rideCentre = true;
await sleep(2500);

// 3. a car on the Send Sky Circuit: Third person with the mouse (no pointer lock in a car: a drag looks)
W.circuit.drive();
await until(() => PL.state.mount === "car", 8000);
await sleep(800);
await setView("shoulder");
await lookAndRead("car third (mouse)", "mouse");
await shot("ridecam-car-third");
await setView("first");
await lookAndRead("car first (mouse)", "mouse");
P.settings.view = "third";
return out;
