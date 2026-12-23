// The riding view's re-centre (public/js/meta/ridecam.js): the ease-back spring, the centre on the ride's way, and the
// camera wired to it (Third and First person on a ride; the free camera and walking untouched).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { RIDE_CAM, createRideCentre, returnRate, springStep, wrap } from "../../public/js/meta/ridecam.js";
import { createCamera } from "../../public/js/meta/camera.js";

const DT = 1 / 60;
const deg = (r) => (r * 180) / Math.PI;

test("ridecam: the spring is critically damped: slow to start, never past home, settled in time", () => {
  const w = returnRate(); // the default
  assert.equal(w, 0.8 * RIDE_CAM.speed);
  let x = Math.PI / 2, v = 0, prev = x, maxStep = 0, firstStep = 0;
  for (let i = 1; i <= 200; i++) {
    [x, v] = springStep(x, v, w, DT);
    assert.ok(x >= 0, `crossed home at frame ${i}: ${x}`);
    assert.ok(x <= prev + 1e-12, `went the wrong way at frame ${i}`);
    const step = prev - x;
    if (i === 1) firstStep = step;
    maxStep = Math.max(maxStep, step);
    prev = x;
  }
  assert.ok(firstStep < maxStep * 0.15, `the first frame should be a fraction of the quickest (${firstStep} vs ${maxStep})`);
  assert.ok(x < 1e-3, `settled, got ${x}`);
  // exact: the same at 30, 60 and 144 fps
  const run = (dt, T) => {
    let a = 1, b = 0;
    for (let t = 0; t < T - 1e-9; t += dt) [a, b] = springStep(a, b, w, dt);
    return a;
  };
  const ref = (1 + w) * Math.exp(-w);
  for (const dt of [1 / 30, 1 / 60, 1 / 144]) assert.ok(Math.abs(run(dt, 1) - ref) < 1e-9, `dt ${dt}`);
  // a long frame (a hitch) can't overshoot either
  [x, v] = springStep(1, 0, w, 0.5);
  assert.ok(x > 0 && x < 1);
});

test("ridecam: the return speed setting runs 1 to 10, anything else the default", () => {
  assert.equal(returnRate(1), 0.8);
  assert.equal(returnRate(10), 8);
  assert.equal(returnRate(99), 8);
  assert.equal(returnRate(0.2), 0.8);
  assert.equal(returnRate("x"), returnRate());
  assert.equal(returnRate(undefined), returnRate());
});

// a ride heading +Z at 8 m/s; the camera looks along its yaw + π
function ride() {
  return { yaw: 0, vx: 0, vz: 8 };
}
const fwdYaw = (h) => h.yaw + Math.PI;

test("ridecam: a look 90° left comes home within about 2 s of letting go, with no swing past", () => {
  const rc = createRideCentre(), h = ride();
  let yaw = fwdYaw(h), pitch = 0.2;
  // a second of looking round to the left (+90° in total: a bigger yaw turns left), then let go
  for (let i = 0; i < 60; i++) ({ yaw, pitch } = rc.step(DT, { camYaw: yaw + Math.PI / 2 / 60, pitch, looked: true, pitch0: 0.2, ...h }));
  assert.ok(Math.abs(wrap(yaw - fwdYaw(h)) - Math.PI / 2) < 1e-6, "looking 90° left");
  const offs = [];
  for (let i = 0; i < 180; i++) {
    ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
    offs.push(wrap(yaw - fwdYaw(h)));
  }
  // held still while they might look again, then home
  assert.ok(Math.abs(offs[Math.round(RIDE_CAM.delay * 60) - 2] - Math.PI / 2) < 1e-9, "waits before it starts back");
  const at2 = Math.abs(offs[119]);
  assert.ok(deg(at2) < 5, `within 5° of forward 2 s after letting go, got ${deg(at2).toFixed(2)}°`);
  for (let i = 1; i < offs.length; i++) assert.ok(offs[i] >= -1e-9 && offs[i] <= offs[i - 1] + 1e-12, `no swing past forward (frame ${i}: ${offs[i]})`);
});

test("ridecam: while they look, the look stays put relative to the ride as it turns", () => {
  const rc = createRideCentre(), h = ride();
  let yaw = fwdYaw(h) + 1, pitch = 0.2;
  rc.step(DT, { camYaw: yaw, pitch, looked: true, pitch0: 0.2, ...h });
  for (let i = 0; i < 120; i++) {
    h.yaw += 0.9 * DT; // a steady turn left, going where it points
    h.vx = Math.sin(h.yaw) * 8;
    h.vz = Math.cos(h.yaw) * 8;
    ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: true, pitch0: 0.2, ...h }));
  }
  assert.ok(Math.abs(wrap(yaw - fwdYaw(h)) - 1) < 0.02, `still 1 rad off the ride's way, got ${wrap(yaw - fwdYaw(h))}`);
});

test("ridecam: a steady turn has the centre on the way it's going (no lag), and the start of a turn is smoothed", () => {
  const rc = createRideCentre(), h = ride();
  let yaw = fwdYaw(h), pitch = 0.2, firstMove = null;
  for (let i = 0; i < 180; i++) {
    h.yaw += 1.2 * DT;
    h.vx = Math.sin(h.yaw) * 8;
    h.vz = Math.cos(h.yaw) * 8;
    const before = yaw;
    ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
    firstMove ??= yaw - before;
  }
  assert.ok(firstMove < 1.2 * DT * 0.5, "the turn's first frame moves the view less than the ride");
  assert.ok(Math.abs(wrap(yaw - fwdYaw(h))) < 0.01, `on the ride's way in a steady turn, got ${deg(wrap(yaw - fwdYaw(h))).toFixed(2)}°`);
});

test("ridecam: a spin in the air, a flip and a sideways landing don't swing the view", () => {
  const rc = createRideCentre(), h = ride();
  let yaw = fwdYaw(h), pitch = 0.2, worst = 0;
  for (let i = 0; i < 30; i++) ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
  // a 720 at 6.4 rad/s (a bike's air spin): the body turns, the way it's going doesn't
  for (let i = 0; i < 118; i++) {
    h.yaw += 6.4 * DT;
    ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
    worst = Math.max(worst, Math.abs(wrap(yaw - Math.PI)));
  }
  // lands 40° sideways, then swings straight
  h.yaw = 0.7;
  for (let i = 0; i < 30; i++) {
    h.yaw *= 0.85;
    ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
    worst = Math.max(worst, Math.abs(wrap(yaw - Math.PI)));
  }
  assert.ok(deg(worst) < 1, `the view held its way, worst ${deg(worst).toFixed(2)}°`);
});

test("ridecam: slow or backing up, the centre is the way the ride points", () => {
  const rc = createRideCentre(), h = { yaw: 0.5, vx: 0, vz: 0 };
  let yaw = fwdYaw(h), pitch = 0.2;
  for (let i = 0; i < 60; i++) ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
  assert.ok(Math.abs(wrap(yaw - fwdYaw(h))) < 1e-6, "stopped: the way it points");
  // reversing from a stop at 4 m/s: the view stays looking out the front
  h.vx = -Math.sin(h.yaw) * 4;
  h.vz = -Math.cos(h.yaw) * 4;
  for (let i = 0; i < 120; i++) ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
  assert.ok(Math.abs(wrap(yaw - fwdYaw(h))) < 1e-3, `backing up keeps the front, got ${wrap(yaw - fwdYaw(h))}`);
});

test("ridecam: a bump off a wall (the way jumps) is eased, not snapped", () => {
  const rc = createRideCentre(), h = ride();
  let yaw = fwdYaw(h), pitch = 0.2;
  for (let i = 0; i < 30; i++) ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
  h.yaw = 1;
  h.vx = Math.sin(1) * 8;
  h.vz = Math.cos(1) * 8;
  const before = yaw;
  ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
  assert.ok(Math.abs(yaw - before) < 0.05, `one frame after the bump the view has barely moved, got ${yaw - before}`);
  for (let i = 0; i < 90; i++) ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.2, ...h }));
  assert.ok(Math.abs(wrap(yaw - fwdYaw(h))) < 0.01, "and then it's on the new way");
});

test("ridecam: the pitch settles back to the level too", () => {
  const rc = createRideCentre(), h = ride();
  let yaw = fwdYaw(h), pitch = 1.1;
  rc.step(DT, { camYaw: yaw, pitch, looked: true, pitch0: 0.08, ...h });
  for (let i = 0; i < 150; i++) ({ yaw, pitch } = rc.step(DT, { camYaw: yaw, pitch, looked: false, pitch0: 0.08, ...h }));
  assert.ok(Math.abs(pitch - 0.08) < 0.02, `pitch home, got ${pitch}`);
});

// ---- wired into the camera -----------------------------------------------------------------------------------------

function rig() {
  const camera = new THREE.PerspectiveCamera(55, 1.6, 0.25, 2400);
  const cam = createCamera(camera, { ray: () => 1e6 });
  const player = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(0, 0, 8), get yaw() { return this.state.yaw; }, grounded: true, state: { speed: 0, flying: false, yaw: 0, mount: "bike", ride: 1 } };
  return { camera, cam, player };
}
const still = { orbit: { dx: 0, dy: 0 }, zoom: 0 };
// the mouse looking 90° left over half a second (camera.js: yaw −= dx × 0.0062 a pixel; a bigger yaw turns left)
const LEFT = -(Math.PI / 2) / 0.0062 / 30;

function lookLeftThenLetGo(cam, player, t0 = 0) {
  let t = t0;
  for (let i = 0; i < 30; i++) cam.update(DT, (t += DT), player, { orbit: { dx: LEFT, dy: 0 }, zoom: 0 }, false, 0);
  const off0 = wrap(cam.yaw - (player.state.yaw + Math.PI));
  const offs = [];
  for (let i = 0; i < 150; i++) {
    cam.update(DT, (t += DT), player, still, false, 0);
    offs.push(wrap(cam.yaw - (player.state.yaw + Math.PI)));
  }
  return { off0, offs, t };
}

for (const view of ["shoulder", "first"]) {
  test(`camera (${view}): riding, a look round eases back to straight ahead, no swing past`, () => {
    const { cam, player } = rig();
    cam.snap(player);
    cam.setView(view);
    cam.update(DT, 0, player, still, false, 0);
    const { off0, offs } = lookLeftThenLetGo(cam, player);
    assert.ok(Math.abs(off0 - Math.PI / 2) < 0.02, `looked ~90° round, got ${deg(off0).toFixed(1)}°`);
    assert.ok(deg(Math.abs(offs[119])) < 5, `back within 5° by 2 s, got ${deg(offs[119]).toFixed(2)}°`);
    for (let i = 1; i < offs.length; i++) assert.ok(offs[i] >= -1e-9 && offs[i] <= offs[i - 1] + 1e-12, `no oscillation (frame ${i})`);
  });
}

test("camera: the free camera keeps its own follow while riding, and on foot nothing re-centres", () => {
  // free: the old swing-in (1.6 s after a look, ~0.9/s) — not the ride's spring
  const a = rig();
  a.cam.snap(a.player);
  a.cam.setView("third");
  a.player.state.speed = 8;
  a.cam.update(DT, 0, a.player, still, false, 0);
  const { offs: free } = lookLeftThenLetGo(a.cam, a.player);
  assert.ok(Math.abs(free[40]) > 1.4, `the free camera is still where it was looked 0.7 s later, got ${deg(free[40]).toFixed(1)}°`);
  assert.ok(!a.cam.state.ride.on, "no ride re-centre in the free camera");
  // on foot in third person: the look stays where it was put
  const b = rig();
  b.player.state.mount = null;
  b.player.state.ride = 0;
  b.cam.snap(b.player);
  b.cam.setView("shoulder");
  b.cam.update(DT, 0, b.player, still, false, 0);
  let t = 0;
  for (let i = 0; i < 30; i++) b.cam.update(DT, (t += DT), b.player, { orbit: { dx: LEFT, dy: 0 }, zoom: 0 }, false, 0);
  const y0 = b.cam.yaw;
  for (let i = 0; i < 150; i++) b.cam.update(DT, (t += DT), b.player, still, false, 0);
  assert.equal(b.cam.yaw, y0, "walking: the view stays where you looked");
});

test("camera: Settings off keeps the look where it was put while riding", () => {
  const { cam, player } = rig();
  cam.snap(player);
  cam.setView("first");
  cam.setRideCentre(false);
  cam.update(DT, 0, player, still, false, 0);
  const { off0, offs } = lookLeftThenLetGo(cam, player);
  assert.ok(Math.abs(offs.at(-1) - off0) < 1e-9, "no re-centre with the setting off");
  const q = rig();
  q.cam.snap(q.player);
  q.cam.setView("first");
  q.cam.setRideCentre(true, 10);
  q.cam.update(DT, 0, q.player, still, false, 0);
  const quick = lookLeftThenLetGo(q.cam, q.player);
  assert.ok(deg(Math.abs(quick.offs[100])) < 1, `the quickest return is home inside 1.7 s, got ${deg(quick.offs[100]).toFixed(2)}°`);
});

test("camera: a car in Third person re-centres on the ride's spring, and the free camera keeps the chase's own swing", () => {
  const { cam, player } = rig();
  player.state.mount = "car";
  player.state.inCar = true;
  cam.snap(player);
  cam.setView("shoulder");
  cam.chase({ x: 0, y: 0, z: 0, yaw: 0, speed: 8 });
  cam.update(DT, 0, player, still, false, 0);
  const { off0, offs } = lookLeftThenLetGo(cam, player);
  assert.ok(Math.abs(off0 - Math.PI / 2) < 0.02);
  assert.ok(deg(Math.abs(offs[119])) < 5, `the car's view is back by 2 s, got ${deg(offs[119]).toFixed(2)}°`);
  for (let i = 1; i < offs.length; i++) assert.ok(offs[i] >= -1e-9, `no swing past (frame ${i})`);
  // turned off, the chase doesn't swing it back either
  cam.setRideCentre(false);
  const off = lookLeftThenLetGo(cam, player, 20);
  assert.ok(Math.abs(off.offs.at(-1) - off.off0) < 1e-6, `the look stays put in the car, moved ${deg(off.offs.at(-1) - off.off0)}°`);
});
