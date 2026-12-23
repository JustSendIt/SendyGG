// A person driving a car (public/js/meta/circuit/drive.js): the Send Sky Circuit in Sendy Universe and Send Racing's
// page drive with the same step, so a lap feels the same in both: the Universe's controls, the eased steering, nitro as
// a press (3 s of rockets, then 5 s to charge), a slick wearing off, the physics, a pad's push and the chase camera.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MOVE, PAD_PUSH, carInput, chasePose, driveStep, moveOf, padPush } from "../../public/js/meta/circuit/drive.js";
import { CARS, CAR_VMAX } from "../../public/js/meta/circuit/cars.js";
import { createCar, speeds } from "../../public/js/meta/circuit/physics.js";
import { KIT, TRACK } from "../../public/js/meta/circuit/track.js";
import { NITRO } from "../../public/js/meta/rocket.js";
import { COURSES, courseOf, courseStep } from "../../public/js/racing/courses.js";

const src = (p) => readFileSync(new URL(`../../public/js/${p}`, import.meta.url), "utf8");
const ctlOf = (x = 0, y = 0, nitro = false) => ({ move: { x, y }, jumpHeld: false, nitro });
const busOf = () => {
  const seen = [];
  return { seen, emit: (type) => seen.push(type) };
};
/** A car on the Sky Circuit's grid, rolling at u m/s. */
function rolling(S, u) {
  const g = TRACK.grid[0], c = createCar(S, { x: g.x, y: g.y, z: g.z, yaw: g.yaw });
  c.vx = Math.sin(c.yaw) * u;
  c.vz = Math.cos(c.yaw) * u;
  return c;
}

test("drive: the Sky Circuit and Send Racing step the car with the same code (nothing of their own to drift apart)", () => {
  const circuit = src("meta/circuit/index.js"), racing = src("racing/main.js");
  for (const [name, f] of [["circuit/index.js", circuit], ["racing/main.js", racing]]) {
    assert.match(f, /import \{[^}]*\bdriveStep\b[^}]*\} from "[./]*(meta\/)?circuit\/drive\.js"|import \{[^}]*\bdriveStep\b[^}]*\} from "\.\/drive\.js"/, `${name} imports driveStep`);
    assert.match(f, /\bdriveStep\(/, `${name} drives with driveStep`);
    assert.match(f, /\bpadPush\(/, `${name} pushes off a pad with padPush`);
    assert.match(f, /\bchasePose\(/, `${name} aims the chase camera with chasePose`);
    // (their own controls-to-pedals, nitro or pad maths would let the two feel different again)
    for (const own of [/\bsteerKeys\(/, /\bnitroStep\(/, /\bautopilot\(/, /\* 13 \* dt/, /me\.nitro\b/])
      assert.doesNotMatch(f, own, `${name}: ${own} belongs in drive.js`);
  }
  // Racing's camera is the Universe's own, and its car is never stepped outside the shared step
  assert.match(racing, /import \{ createCamera \} from "\.\.\/meta\/camera\.js"/);
  assert.match(racing, /\bcam\.chase\(/);
  assert.doesNotMatch(racing, /\bstepCar\(/);
});

test("drive: the controls as the Universe reads them (controls.js): keys summed and cut to length 1", () => {
  const controls = src("meta/controls.js"), m = controls.match(/const MOVE = (\{[^\n]*\});/);
  assert.ok(m, "controls.js has its MOVE table");
  assert.deepEqual(MOVE, JSON.parse(m[1].replace(/(\w+):/g, '"$1":')), "drive.js's keys move as controls.js's do");
  assert.deepEqual(moveOf(new Set(["KeyW"])), { x: 0, y: 1 });
  const wd = moveOf(new Set(["KeyW", "KeyD"]));
  assert.ok(Math.abs(wd.x - Math.SQRT1_2) < 1e-9 && Math.abs(wd.y - Math.SQRT1_2) < 1e-9, "W with D is 0.71 of each, as in the Universe");
  assert.deepEqual(moveOf(new Set(["KeyA", "KeyD"])), { x: 0, y: 0 });
  const st = moveOf(new Set(), { x: 0.4, y: 0.3 });
  assert.ok(Math.abs(st.x - 0.4) < 1e-9 && Math.abs(st.y - 0.3) < 1e-9, "a stick as it is");
  // forward the throttle, back the brake, across the steering (a key's eased in, a stick's at once)
  const c = rolling(CARS[0], 30), inp = carInput();
  driveStep(c, TRACK, inp, ctlOf(0.6, 0.5), 1 / 60, { gauge: { nitroT: 0, coolT: 0 }, bus: busOf() });
  assert.equal(inp.thr, 0.5);
  assert.equal(inp.brake, 0);
  assert.equal(inp.steer, 0.6, "a stick's steer at once");
  const k = carInput();
  driveStep(c, TRACK, k, ctlOf(1, 0), 1 / 60, { gauge: { nitroT: 0, coolT: 0 }, bus: busOf() });
  assert.ok(k.steer > 0 && k.steer < 0.2, `a key's steer eases in (${k.steer})`);
  driveStep(c, TRACK, k, ctlOf(0, -1), 1 / 60, { gauge: { nitroT: 0, coolT: 0 }, bus: busOf() });
  assert.equal(k.brake, 1);
});

test("drive: nitro is a press: 3 s of rockets past what the tyres put down, then 5 s to charge; none on the grid", () => {
  const S = CARS[0], dt = 1 / 60, bus = busOf(), gauge = { nitroT: 0, coolT: 0 };
  // on the grid the press is dropped
  const g = rolling(S, 0), gi = carInput(), press = ctlOf(0, 1, true);
  driveStep(g, TRACK, gi, press, dt, { held: true, gauge, bus });
  assert.equal(gauge.nitroT, 0);
  assert.equal(press.nitro, false, "the press is used up");
  assert.equal(gi.boost, false);
  // a press on the way: it burns for NITRO.burn s (the press used, holding nothing), then charges NITRO.cool s
  const a = rolling(S, 30), b = rolling(S, 30), ia = carInput(), ib = carInput(), gb = { nitroT: 0, coolT: 0 };
  let t = 0, burnt = 0;
  const ctl = ctlOf(0, 1, true);
  while (t < NITRO.burn + 0.5) {
    driveStep(a, TRACK, ia, ctl, dt, { gauge, bus });
    driveStep(b, TRACK, ib, ctlOf(0, 1), dt, { gauge: gb, bus: busOf() });
    if (ia.boost) burnt += dt;
    t += dt;
  }
  assert.ok(Math.abs(burnt - NITRO.burn) < 2 * dt, `burns ${burnt.toFixed(2)} s`);
  assert.deepEqual(bus.seen.slice(0, 2), ["nitroStart", "nitroEnd"]);
  assert.ok(gauge.coolT > NITRO.cool - 0.6, "charging");
  assert.ok(speeds(a).u > speeds(b).u + 4, `the rockets push: ${speeds(a).u.toFixed(1)} against ${speeds(b).u.toFixed(1)} m/s`);
  // pressed again while charging: not yet; ready after the rest of the charge
  ctl.nitro = true;
  driveStep(a, TRACK, ia, ctl, dt, { gauge, bus, auto: true });
  assert.equal(ia.boost, false);
  assert.equal(bus.seen.at(-1), "nitroNotReady");
  for (t = 0; t < NITRO.cool; t += dt) driveStep(a, TRACK, ia, ctlOf(), dt, { gauge, bus, auto: true });
  assert.equal(bus.seen.at(-1), "nitroReady");
  assert.equal(gauge.coolT, 0);
});

test("drive: a boost pad's push is 13 m/s² up to a little past the car's top speed, never past KIT.vCap", () => {
  for (const S of CARS) {
    const c = rolling(S, 20), cap = Math.min((S.top / 3.6) * PAD_PUSH.over, KIT.vCap);
    padPush(c, 0.1);
    assert.ok(Math.abs(Math.hypot(c.vx, c.vz) - 20 - PAD_PUSH.a * 0.1) < 1e-9, S.id);
    for (let k = 0; k < 400; k++) padPush(c, 0.05);
    assert.ok(Math.abs(Math.hypot(c.vx, c.vz) - cap) < 1e-6, `${S.id} held at ${cap.toFixed(1)} m/s`);
    assert.ok(cap <= KIT.vCap && KIT.vCap < CAR_VMAX + 8, "inside what Racing's server keeps (vmax)");
  }
  const air = rolling(CARS[0], 20);
  air.air = true;
  padPush(air, 0.1);
  assert.equal(Math.hypot(air.vx, air.vz), 20, "no push in the air");
});

test("drive: a slick wears off: an item's, and a Racing course's ice once you're off it", () => {
  const c = rolling(CARS[0], 30), inp = carInput(), gauge = { nitroT: 0, coolT: 0 }, bus = busOf();
  c.slipT = 0.5;
  c.stun = 0.3;
  for (let t = 0; t < 0.6; t += 1 / 60) driveStep(c, TRACK, inp, ctlOf(0, 1), 1 / 60, { gauge, bus, auto: true });
  assert.equal(c.slipT, 0);
  assert.equal(c.stun, 0);
  // over each course's ice and on: never on the ice's grip for long after it
  const iced = COURSES.filter((d) => courseOf(d.id).zones.some((z) => z.slip));
  assert.ok(iced.length >= 1);
  for (const def of iced) {
    const K = courseOf(def.id), T = K.T, g = T.grid[0], car = createCar(CARS[0], { x: g.x, y: g.y, z: g.z, yaw: g.yaw }), ci = carInput();
    Object.assign(car, { s: g.s, padT: 0 });
    let slick = 0, longest = 0, wasOnIce = false;
    for (let t = 0; t < 120; t += 1 / 60) {
      const sb = car.s;
      driveStep(car, T, ci, ctlOf(), 1 / 60, { gauge: { nitroT: 0, coolT: 0 }, bus, auto: true });
      const before = car.slipT;
      courseStep(K, car, 1 / 60, sb, null);
      const onIce = car.slipT > before; // (the ice sets it again each step: courses.js)
      wasOnIce ||= onIce;
      slick = car.slipT > 0 && !onIce ? slick + 1 / 60 : 0;
      longest = Math.max(longest, slick);
    }
    assert.ok(wasOnIce, `${def.id}: the autopilot crosses its ice`);
    assert.ok(longest < 0.2, `${def.id}: slick ${longest.toFixed(2)} s after the ice`);
  }
});

test("drive: the chase camera rides the car, and in a drift looks half down the slide", () => {
  const c = rolling(CARS[0], 40);
  const p = chasePose(c);
  assert.equal(p.yaw, c.yaw);
  assert.ok(Math.abs(p.speed - 40) < 1e-9);
  c.dk = 1;
  const head = Math.atan2(c.vx, c.vz);
  c.yaw = head + 0.4;
  assert.ok(Math.abs(chasePose(c).yaw - (head + 0.2)) < 1e-9);
});

test("racing: with the Circuit's nitro lit whenever it's ready and every pad's push, honest laps stay over the floor", () => {
  // (the five cars with the most power for their weight, every course; the server's floor is L / 62 m/s)
  const quick = [...CARS].sort((a, b) => b.P / b.m - a.P / a.m).slice(0, 5), dt = 1 / 60, bus = busOf();
  for (const def of COURSES) {
    const K = courseOf(def.id), T = K.T, L = T.length;
    for (const S of quick) {
      const g = T.grid[0], c = createCar(S, { x: g.x, y: g.y, z: g.z, yaw: g.yaw }), inp = carInput(), gauge = { nitroT: 0, coolT: 0 }, ctl = ctlOf();
      Object.assign(c, { s: g.s, padT: 0 });
      let t = 0, prev = c.s, start = null, lap = null, top = 0;
      const knocked = new Set();
      while (t < 240 && lap == null) {
        ctl.nitro = gauge.nitroT <= 0 && gauge.coolT <= 0;
        const sb = c.s;
        driveStep(c, T, inp, ctl, dt, { gauge, bus, auto: true });
        courseStep(K, c, dt, sb, knocked);
        if (c.padT > 0) padPush(c, dt);
        t += dt;
        top = Math.max(top, Math.hypot(c.vx, c.vz));
        if (prev > L * 0.8 && c.s < L * 0.2) start == null ? ((start = t), knocked.clear()) : (lap = t - start);
        prev = c.s;
      }
      assert.ok(lap != null, `${def.id} in the ${S.id}: a flying lap`);
      assert.ok(lap * 1000 > K.minLapMs * 1.15, `${def.id} in the ${S.id}: ${lap.toFixed(1)} s is near the floor (${K.minLapMs} ms)`);
      assert.ok(top < CAR_VMAX + 8, `${def.id} in the ${S.id}: ${top.toFixed(1)} m/s`);
    }
  }
});
