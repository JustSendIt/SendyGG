// The Send Spire's rock (public/js/meta/peak/rock.js): solid on every side to everything that moves in the Universe, and
// climbed the easy way (public/js/engine/climbflow.js) from anywhere round it. Owner, 2026-12-26: "Fix the collision at
// the bottom of the rock climbing wall … Make sure the whole spire is solid all the way around. Also make the wall
// climbable and make it easier". Skis went straight through it: they ride the snow's height, and the snow knew no rock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROCK, rockWall, solidSpire } from "../../public/js/meta/peak/rock.js";
import { spireOf } from "../../public/js/meta/peak/site.js";
import { FLOW, createFlow, createGait, knock, leapTo, limbAt, regrab, stepFlow, stepGait } from "../../public/js/engine/climbflow.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { TUNE, createPlayer } from "../../public/js/meta/player.js";
import { createRide } from "../../public/js/meta/ski/ride.js";
import { createSled, stepSled } from "../../public/js/meta/sled/physics.js";
import { createBike, stepBike } from "../../public/js/meta/bike/physics.js";
import { MOTO } from "../../public/js/meta/moto/physics.js";
import { createAtv, stepAtv } from "../../public/js/meta/atv/physics.js";
import { mountainsOf } from "../../public/js/meta/ski/resort.js";
import { loadSky } from "../rings.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(HERE, "..", "..", "public");
const M = mountainsOf(loadSky(path.join(PUB, "meta", "sky.json")).doc);
const S = spireOf(...M.center), [C0, C1] = S.center;
const snow = (x, z) => M.heightAt(x, z);
const W = rockWall(S, { groundAt: snow });
const BEARINGS = Array.from({ length: 36 }, (_, i) => i * 10);
const DT = 1 / 60;

/** The world's colliders out there, as ski/index.js and peak/index.js stack them: the snow, then the rock. */
function world({ pos = null, vel = null } = {}) {
  const colliders = createColliders({ islandAt: () => null });
  const ground0 = colliders.ground;
  colliders.ground = (x, z, y, step, roofs) => Math.max(ground0(x, z, y, step, roofs), snow(x, z));
  const solid = solidSpire({ S, groundAt: snow, colliders });
  solid.install({ pos, vel });
  return { colliders, solid };
}
/** How far inside the rock a body at (x, y, z) is, m (its shins up: a step's height is a step). */
const inside = (x, y, z, step = 0.6) => S.rhoAt(x, z, y + step) - Math.hypot(x - C0, z - C1);
const out = (deg, r) => {
  const th = S.thC + (deg * Math.PI) / 180;
  return [C0 + Math.cos(th) * r, C1 + Math.sin(th) * r];
};
const yawIn = (x, z) => Math.atan2(C0 - x, C1 - z);

test("spire: on foot, on nitro and flying at any height, from every side, the rock stops you (and its foot is a walk up)", () => {
  let shelf = 0;
  for (const deg of BEARINGS)
    for (const way of ["walk", "nitro", "fly"]) {
      const layout = { islandAt: () => null, field: () => 1e3, bounds: [-9e3, -9e3, 9e3, 9e3] };
      const w = { colliders: null };
      const colliders = { ...createColliders(layout) };
      Object.assign(colliders, world().colliders);
      const player = createPlayer({ colliders, layout, bus: { emit() {} }, edge: { holdLine: () => false, holdTop: () => false } });
      w.colliders = colliders;
      const [x, z] = out(deg, 135);
      const h = way === "fly" ? 90 + ((deg * 37) % 480) : snow(x, z);
      player.place(x, h, z, yawIn(x, z));
      if (way === "fly") player.fly(true);
      const input = { move: { x: 0, y: 1 }, runNow: true, jump: false, jumpHeld: false, pound: false, descendHeld: false, nitro: way !== "walk" };
      // (the camera behind you, looking at the axis)
      for (let i = 0; i < 60 * 16; i++) {
        const dt = i % 7 ? DT : 1 / 20, cam = Math.atan2(player.pos.x - C0, player.pos.z - C1);
        player.update(dt, input, cam);
        input.nitro = way === "fly" && i % 60 === 0;
        assert.ok(inside(player.pos.x, player.pos.y, player.pos.z) < 0.02, `${way} at ${deg}°: ${inside(player.pos.x, player.pos.y, player.pos.z).toFixed(2)} m into the rock at y ${player.pos.y.toFixed(1)}`);
      }
      // on foot you end up standing at the wall, on the base ledge or the snow above it: right by the rock to climb
      if (way === "walk") {
        const q = W.at(player.pos.x, player.pos.z, player.pos.y + 0.9);
        assert.ok(q.w < 0.8 && player.pos.y > S.base - 0.1, `walking in at ${deg}° you reach the rock (${q.w.toFixed(1)} m off it, y ${player.pos.y.toFixed(1)})`);
        shelf++;
      }
    }
  assert.equal(shelf, BEARINGS.length);
});

test("spire: skis come off at the rock (fast, it's a crash), and never go in, from every side at every speed", () => {
  const { solid } = world();
  for (const deg of BEARINGS)
    for (const v of [4, 9, 16, 28]) {
      const [x, z] = out(deg, 124);
      let crashes = 0, off = null;
      const ride = createRide({
        heightAt: snow,
        normalAt: (a, b, o = [0, 1, 0]) => {
          const e = 0.5, hx = snow(a + e, b) - snow(a - e, b), hz = snow(a, b + e) - snow(a, b - e), n = Math.hypot(hx, 2 * e, hz);
          return (o[0] = -hx / n), (o[1] = (2 * e) / n), (o[2] = -hz / n), o;
        },
        treeAt: (a, b) => (Math.hypot(ride.s.vx, ride.s.vz) > ROCK.crash && solid.overSnow(a, b) ? "rock" : false),
      });
      ride.place(x, snow(x, z), z, yawIn(x, z), v);
      for (let i = 0; i < 60 * 40 && !off; i++) {
        const s = ride.s, from = [s.x, s.z], hs = Math.hypot(s.vx, s.vz);
        // (held at its speed, straight at the axis: the slope would turn it away)
        if (!s.crash && hs > 0.1) {
          const d = Math.hypot(C0 - s.x, C1 - s.z);
          (s.vx = ((C0 - s.x) / d) * v), (s.vz = ((C1 - s.z) / d) * v), (s.heading = yawIn(s.x, s.z));
        }
        for (const e of ride.step(DT, { steer: 0, fwd: 1, jump: i % 90 === 40, grab: false })) if (e.type === "crash" && e.why === "rock") crashes++;
        off = solid.skis(s, from);
        if (!off) assert.ok(inside(s.x, Math.max(s.y, snow(s.x, s.z)), s.z, 1.2) < 0.05, `at ${deg}°, ${v} m/s: in the rock by ${inside(s.x, s.y, s.z, 1.2).toFixed(2)} m`);
        if (crashes) break;
      }
      assert.ok(off || crashes, `at ${deg}°, ${v} m/s it stops you`);
      if (off) assert.ok(inside(off.x, off.y, off.z, ROCK.step + 0.1) < 0.05, `skis off at ${deg}°, ${v} m/s you stand by the rock, not in it (${inside(off.x, off.y, off.z, ROCK.step + 0.1).toFixed(2)})`);
      if (v < 10) assert.ok(off && !crashes, "slow, they just come off");
    }
});

test("spire: you walk at its foot, on every side: skis slid you off down the snow before you got to the wall", () => {
  const { solid } = world();
  for (const deg of BEARINGS) {
    // straight in: where the rock stands out of the snow, then on foot from it to 45 m out, on skis again beyond that
    let r = 160;
    while (r > 20 && !solid.overSnow(...out(deg, r))) r -= 0.5;
    assert.ok(r > 30, `rock at ${deg}°`);
    for (const d of [1, 8, 20, 36]) assert.ok(solid.byFoot(...out(deg, r + d)), `${d} m off it at ${deg}° you walk`);
    assert.ok(!solid.byFoot(...out(deg, r + 60)), "and out on the snow you ski");
  }
});

test("spire: a snowmobile, a mountain bike, a motorbike and an ATV flat out at it from every side: none goes in", () => {
  const { colliders, solid } = world();
  const p = { x: 0, y: 0, z: 0 };
  const onSnow = { heightAt: snow, powderAt: () => 0.2, surfaceAt: () => "snow", blocked: (x, z) => (solid.overSnow(x, z) ? "rock" : false) };
  let at = 0;
  const under = (x, z) => colliders.ground(x, z, at + 0.3, 0.45);
  const byWalls = (r) => ({
    heightAt: under, surfaceAt: () => "snow", vertAt: () => 0,
    blocked: (x, z) => {
      Object.assign(p, { x, y: at, z });
      return colliders.push(p, r, at, at + 1.3) ? "wall" : false;
    },
  });
  const rides = [
    ["snowmobile", createSled, stepSled, onSnow, {}], ["mountain bike", createBike, stepBike, onSnow, {}],
    ["motorbike", createBike, stepBike, byWalls(0.3), { spec: MOTO }], ["ATV", createAtv, stepAtv, byWalls(0.45), {}],
  ];
  for (const [name, make, step, env, o] of rides)
    for (const deg of BEARINGS) {
      const [x, z] = out(deg, 150);
      const h = make({ x, y: snow(x, z), z, yaw: yawIn(x, z), ...o });
      h.rider = true;
      h.gy = h.y;
      let near = Infinity;
      for (let i = 0; i < 60 * 14; i++) {
        at = h.y;
        // (thrown off or knocked round: back on, and at it again)
        if (h.crashed || i % 120 === 0) (h.crashed = false), (h.rider = true), (h.yaw = yawIn(h.x, h.z));
        step(h, DT, { thr: 1, steer: 0, rocket: i % 300 < 120 }, env);
        const d = inside(h.x, h.y, h.z, 1);
        assert.ok(d < 0.6, `${name} at ${deg}°: ${d.toFixed(2)} m into the rock (y ${h.y.toFixed(1)})`);
        near = Math.min(near, -d);
      }
      assert.ok(near < 60, `${name} at ${deg}° got there`);
    }
});

test("spire: hold up from anywhere round it and you climb to the summit: over its ledges, round the prow, never falling", () => {
  for (const deg of [0, 2, 9, 20, 34, 60, 95, 130, 180, 220, 265, 300, 330, 350]) {
    const [x, z] = out(deg, 120), a = W.at(x, z, S.base + 2).a;
    const c = createFlow(W, { a, y: W.floor(a, S.base + 1) + FLOW.feet + 0.1 });
    let t = 0, ledges = 0;
    while (t < 420) {
      const y0 = c.y, a0 = c.a;
      for (const e of stepFlow(c, DT, { x: 0, y: 1 }, W)) assert.ok(!["fall", "caught", "off", "floor"].includes(e), `${e} at ${deg}°, y ${c.y.toFixed(0)}`);
      assert.ok(Number.isFinite(c.a + c.y + c.grip) && Math.hypot((c.a - a0) * W.k(c.a, c.y), c.y - y0) < 0.3, "smooth, a step at a time");
      t += DT;
      if (c.phase !== "top") continue;
      if (c.mantle.top) break;
      ledges++;
      regrab(c, W, { a: c.a, y: c.mantle.lip + FLOW.feet + 0.1 });
    }
    assert.ok(c.phase === "top" && c.mantle.top, `from ${deg}° to the top (y ${c.y.toFixed(0)} after ${t.toFixed(0)} s)`);
    assert.ok(t > 90 && t < 240, `in ${t.toFixed(0)} s`);
    if (deg === 20) assert.equal(ledges, 5, "over each of the face's ledges");
  }
});

test("climbing: the body goes where you hold, a hand and the opposite foot at a time; stop and your grip comes back; spent, you shake out and go on", () => {
  const c = createFlow(W, { a: 20, y: S.base + 3 });
  const go = (x, y, s, more = {}) => { const ev = []; for (let i = 0; i < s / DT; i++) ev.push(...stepFlow(c, DT, { x, y, ...(i ? {} : more) }, W)); return ev; };
  const y0 = c.y, a0 = c.a;
  assert.ok(go(0, 1, 2).filter((e) => e === "grab").length >= 6, "hand over hand");
  assert.ok(c.y - y0 > 3 && Math.abs(c.a - a0) < 0.2, "up is up");
  go(1, 0, 1.5);
  assert.ok(c.a > a0 + 1.2, "right is right");
  go(0, -1, 1);
  assert.ok(c.vy < -1, "down is down");
  let two = 0;
  for (let i = 0; i < 200; i++) {
    stepFlow(c, DT, { x: Math.sin(i / 30), y: 1 }, W);
    let on = 0;
    for (const n of ["lh", "rh", "lf", "rf"]) {
      const q = limbAt(c.gait, n), d = Math.hypot((q.a - c.a) * W.k(c.a, c.y), q.y - c.y);
      assert.ok(d < 1.85, `${n} ${d.toFixed(2)} m from the hips`);
      if (c.gait.L[n].k >= 1) on++;
    }
    assert.ok(on >= 1, "never off it");
    if (on >= 2) two++;
  }
  assert.ok(two > 190, `two hold while two move, but for a scramble at a turn (${two} of 200 frames)`);
  // grip: down as you go, back as you hang; at nothing left you shake out, still on, then can go again
  c.grip = 0.02;
  assert.ok(go(0, 1, 1).includes("tired"));
  assert.equal(c.phase, "on");
  const hung = c.y;
  assert.ok(go(0, 1, 2.5).includes("fresh"), "and it comes back by itself, the stick still held");
  assert.ok(c.y > hung, "and you climb on");
  go(0, 0, 4);
  assert.equal(c.grip, 1);
  // let go, or down to what's under you: off
  assert.ok(go(0, 0, 0.1, { off: true }).includes("off"));
  const d = createFlow(W, { a: 20, y: S.base + 2 });
  const ev = [];
  for (let i = 0; i < 300 && d.phase === "on"; i++) ev.push(...stepFlow(d, DT, { x: 0, y: -1 }, W));
  assert.ok(ev.includes("floor") && Math.abs(d.y - FLOW.feet - S.base) < 0.2, "down onto the base ledge");
});

test("climbing: a leap lands where its ring shows, over a gap you can't climb; pressed again as you land it's a perfect catch; at nothing it's a short hop", () => {
  // a flat wall 40 m high, blank between 10 and 11.6 m, and from a = 6 on
  const wall = { k: () => 1, grab: (a, y) => (Math.abs(a) > 6 || (y > 10 && y < 11.6) ? 0 : 0.8), steep: () => 90, hold: () => null, lip: (a, y0, y1) => (y0 < 40 && y1 >= 40 ? { y: 40, top: true } : null), floor: () => 0 };
  const c = createFlow(wall, { a: 0, y: 5 });
  const step = (o) => stepFlow(c, DT, { x: 0, y: 1, ...o }, wall);
  const ev = [];
  for (let i = 0; i < 400; i++) ev.push(...step());
  assert.ok(ev.includes("blank") && c.y < 10 && c.phase === "on", `the blank stops you under it (${c.y.toFixed(2)})`);
  const to = leapTo(c, 0, 1, wall);
  assert.ok(to && to.gap && to.y > 11, "the ring's past the gap");
  assert.deepEqual([c.target.a, c.target.y], [to.a, to.y]);
  const g0 = c.grip;
  assert.ok(step({ leap: true }).includes("leap"));
  const T = c.leap.T;
  for (let t = DT; t < T - 0.07; t += DT) step();
  step({ leap: true });
  const got = [];
  for (let i = 0; i < 12; i++) got.push(...step());
  assert.ok(got.includes("perfect") && got.includes("catch"));
  assert.ok(c.y > 11.2 && g0 - c.grip < FLOW.grip.leap * 0.6, "over it, for almost nothing");
  // without the press it costs the whole leap; toward the wall's end there's nothing: a hop, and back
  const a = createFlow(wall, { a: 5.6, y: 20 });
  assert.deepEqual(stepFlow(a, DT, { x: 1, y: 0, leap: true }, wall), ["short"]);
  for (let i = 0; i < 40; i++) stepFlow(a, DT, { x: 0, y: 0 }, wall);
  assert.ok(a.phase === "on" && Math.abs(a.a - 5.6) < 1e-6 && a.falls === 0, "never a fall");
  // knocked off, you drop till your hands find rock, never further than the rope lets you
  const k = createFlow(wall, { a: 0, y: 30 });
  assert.equal(knock(k, 1, 1), true);
  for (let i = 0; i < 120; i++) stepFlow(k, DT, { x: 0, y: 0 }, wall);
  assert.ok(k.phase === "on" && k.y > 30 - FLOW.fall.max - 1 && k.falls === 1);
  // and over the top
  const s = createFlow(wall, { a: 0, y: 37 });
  const top = [];
  for (let i = 0; i < 200 && s.phase !== "top"; i++) top.push(...stepFlow(s, DT, { x: 0, y: 1 }, wall));
  assert.ok(top.includes("lip") && top.includes("top") && s.y > 40.5);
});

test("climbing: another climber's hands and feet follow their body (createGait), at any frame rate, without a NaN", () => {
  const g = createGait(W, { a: 20, y: 80 });
  let a = 20, y = 80;
  for (let i = 0; i < 300; i++) {
    const dt = i % 5 ? DT : 0.1, vy = i < 150 ? 2.6 : 0;
    y += vy * dt;
    stepGait(g, dt, a, y, 0, vy, W);
    for (const n of ["lh", "rh", "lf", "rf"]) {
      const q = limbAt(g, n);
      assert.ok(Number.isFinite(q.a + q.y + q.out) && Math.abs(q.y - y) < 1.9);
    }
  }
  a = 90;
  stepGait(g, DT, a, y, 0, 0, W); // (warped: all four there with them)
  for (const n of ["lh", "rh", "lf", "rf"]) assert.ok(Math.abs(limbAt(g, n).a - 90) < 2);
});

test("the page: the world climbs with the same core, skis ask the rock, and phones get no wall of buttons for it", () => {
  const read = (f) => readFileSync(path.join(PUB, f), "utf8");
  const ix = read("js/meta/peak/index.js"), ski = read("js/meta/ski/index.js");
  assert.match(ix, /solidSpire\(\{ S, groundAt, colliders \}\)/);
  assert.match(ix, /if \(mode === "off"\) return tryGrab\(dt, input, camYaw\)/, "walking into it climbs it");
  assert.match(ix, /verb: "Let go"[^\n]*leave: true/, "E is the way off");
  assert.match(ski, /peak\?\.solid\.skis\(ride\.s, from\)/);
  assert.match(ski, /rockAt\(p\.x, p\.z\) \|\| peak\?\.byFoot\(p\.x, p\.z\)\) return false/, "on foot at its foot");
  for (const f of ["js/meta/sled/index.js", "js/meta/bike/index.js"]) assert.match(read(f), /rockAt\(x, z\) && "rock"/, f);
  assert.match(read("js/meta/peak/hud.js"), /touch\.classList\.toggle\("on", m === "climb" && isTouch\(\)\)/, "its extra buttons are the expert's only");
  assert.ok(TUNE.radius < 0.66, "a body pushed up to the rock is within a grab of it (tryGrab)");
});
