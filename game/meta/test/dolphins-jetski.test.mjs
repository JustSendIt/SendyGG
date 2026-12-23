// Dolphins and jet skis (public/js/meta/sea/dolphins.js, sea/creatures.js, sea/hud.js, jetski.js, bump.js). The owner:
// "make sure dolphins don't come when users are on jet skis cause it knocks them off." Thrown off a ski far out, you
// were a swimmer, so the pod came; back on the ski, it swam off from right beside you at the surface, solid to the ski
// (a "dolphin" in bump.js's vehicles: a hard enough head-on throws a rider off), with the 🐬 "Call back" button up the
// whole time, and pressing that dove you into the sea, off the ski. Now no dolphin is ever a vehicle; any dolphin near
// someone riding a jet ski (the pod or a wild one) swims off square to the rider's line and dives under it; there's no
// 🐬 on a jet ski (and calling them from the Menu never takes you off one); and the pod doesn't come and ask a swimmer
// who's right by a jet ski (about to get back on). On a toy island 40 m across the origin, the sea all round.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { DOLPHIN, createDolphinHelp, jetRiders, showsButton, skiDodge, skiGap } from "../../public/js/meta/sea/dolphins.js";
import { deepMap } from "../../public/js/meta/sea/deep.js";
import { BUMP, createBumps } from "../../public/js/meta/bump.js";
import { createJetskis } from "../../public/js/meta/jetski.js";
import { WATER_Y } from "../../public/js/meta/waves.js";

// (the creatures' sounds are the browser's: a stand-in page for them, as xmasdeco.test.mjs, a hidden one: no sound plays)
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, removeEventListener() {}, documentElement: { classList: { contains: () => false } }, hidden: true, querySelector: () => null };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { createCreatures } = await import("../../public/js/meta/sea/creatures.js");

const R = 40; // the toy island's radius
const field = (x, z) => Math.hypot(x, z) - R;
const deep = deepMap([-700, -700, 700, 700], (x, z) => field(x, z) < 0, [0, 0]);

test("keeping clear: a dolphin near a jet-ski rider's way goes square off its line (and only then); riders and the nearest ski from bump.js's list", () => {
  // a rider at the origin heading +z at 25 m/s: their way is the next 37.5 m of sea ahead
  const rider = { x: 0, z: 0, vx: 0, vz: 25 };
  assert.equal(skiDodge({ x: 40, z: 10 }, [rider]), null, "well off to the side: left be");
  assert.equal(skiDodge({ x: 0, z: 80 }, [rider]), null, "far ahead, past where they'll be in a moment");
  assert.equal(skiDodge({ x: 0, z: -30 }, [rider]), null, "well behind");
  for (const [x, z] of [[0.5, 20], [-0.5, 20], [3, 5], [-6, 30], [0, 0.2], [8, -4]]) {
    const d = skiDodge({ x, z }, [rider]);
    assert.ok(d, `in the way at ${x},${z}`);
    assert.ok(Math.abs(d.x) >= DOLPHIN.clear, `off the line (${d.x.toFixed(1)})`);
    assert.equal(Math.sign(d.x), Math.sign(x || 1), "to the side it's already on");
    assert.ok(Math.abs(d.z - Math.max(0, Math.min(37.5, z))) < 1e-9, "square off it: no running ahead of the ski");
    assert.ok(d.near > 0 && d.near <= 1);
  }
  // one sitting still: straight away from them; dead on top: off anywhere
  const still = skiDodge({ x: -3, z: 4 }, [{ x: 0, z: 0, vx: 0, vz: 0 }]);
  assert.ok(Math.hypot(still.x, still.z) >= DOLPHIN.clear && still.x < 0 && still.z > 0);
  assert.ok(skiDodge({ x: 0, z: 0 }, [{ x: 0, z: 0 }]));
  // two riders: the nearer one's way counts
  const two = skiDodge({ x: 50, z: 3 }, [rider, { x: 52, z: 0, vx: -20, vz: 0 }]);
  assert.ok(two && Math.abs(two.z) >= DOLPHIN.clear, "square off the second rider's line (it rides along x)");

  // who's riding: your ridden ski, another rider's (bump.js lists those only while ridden); not a parked ski, a surfer
  const mine = { kind: "jet", h: { x: 1, z: 2, rider: true }, moves: true }, parked = { kind: "jet", h: { x: 30, z: 0, rider: false }, moves: true };
  const theirs = { kind: "jet", h: { x: 9, z: 9, vx: 3, vz: 0 }, moves: false }, sled = { kind: "sled", h: { x: 0, z: 0 }, moves: false }, surf = { kind: "surf", h: { x: 0, z: 0 }, moves: false };
  assert.deepEqual(jetRiders([mine, parked, theirs, sled, surf]), [mine.h, theirs.h]);
  assert.equal(skiGap([parked, sled], 27, 4), 5, "the nearest jet ski, ridden or not");
  assert.equal(skiGap([sled, surf], 0, 0), Infinity);
});

test("the pod doesn't come and ask a swimmer right by a jet ski (about to ride it), nor anyone on one; calling them still works", () => {
  const h = createDolphinHelp();
  const run = (secs, s) => {
    const all = [];
    for (let t = 0; t < secs; t += 0.1) all.push(...h.step(0.1, s));
    return all.map((e) => e.type);
  };
  assert.deepEqual(run(10, { swimming: false, off: 200, ski: 0 }), [], "on a jet ski far out: never");
  assert.deepEqual(run(10, { swimming: true, off: 200, ski: DOLPHIN.skiNear - 1 }), [], "thrown off, swimming by your ski: not now");
  assert.deepEqual(run(0.2, { swimming: true, off: 200, ski: DOLPHIN.skiNear + 5 }), ["come"], "swum away from it: they come and ask");
  assert.deepEqual(run(DOLPHIN.arrive + 0.1, { swimming: true, off: 200, ski: 40 }), ["ask"]);
  assert.ok(h.accept());
  run(0.2, { swimming: true, off: 200, ski: 40 });
  assert.ok(h.helping);
  // up onto a jet ski: off they go
  assert.deepEqual(run(DOLPHIN.leave + 0.2, { swimming: false, off: 200, ski: 0 }), ["bye", "gone"]);
  // called by a ski: they come (you asked)
  assert.ok(h.call(true));
  assert.ok(run(DOLPHIN.arrive + 0.2, { swimming: true, off: 200, ski: 3 }).includes("help"));
  // the 🐬 button (sea/hud.js): never on a jet ski, where "Call back" as they swim off used to dive you off the ski
  assert.equal(showsButton({ swimming: true, riding: false, near: false }), true, "swimming: call them");
  assert.equal(showsButton({ swimming: false, riding: false, near: true }), true, "up on an island as they swim off: call them back");
  assert.equal(showsButton({ swimming: false, riding: true, near: true }), false, "on a jet ski as they swim off: no button");
  assert.equal(showsButton({ swimming: false, riding: true, near: false }), false);
  assert.equal(showsButton({ swimming: false, riding: false, near: false }), false);
});

// the sea, the creatures and the helper pod, the jet skis and the vehicles' bumps, all as world.js wires them
function world() {
  const entries = new Map();
  const player = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), state: { frozen: false, flying: false, swim: 0, yaw: 0, speed: 0, grounded: true }, hooks: {} };
  const ocean = { WATER_Y, fieldMin: field, surfaceAt: () => WATER_Y, rockAt: () => false, splash() {}, ripple() {}, bubbles() {}, swim: { stop() {} } };
  const layout = { regionIds: ["town"], places: new Map([["hall", { id: "hall", region: "town", x: 0, z: 0 }]]), regionAt: () => "town", bounds: [-60, -60, 60, 60], center: [0, 0], bridges: [] };
  const interact = {
    add(o) {
      entries.set(o.id, o);
      return () => entries.get(o.id) === o && entries.delete(o.id);
    },
  };
  const bumps = createBumps();
  const camera = { position: new THREE.Vector3() };
  // (the course's signs are drawn on a page's canvas: made here with no page, as jetski.test.mjs makes them)
  const page = globalThis.document;
  delete globalThis.document;
  const skis = createJetskis({ scene: new THREE.Group(), layout, player, avatar: { motion: {} }, bus: { emit() {} }, interact, ocean, bumps });
  globalThis.document = page;
  const sea = createCreatures({ scene: new THREE.Group(), eng: { tier: 1 }, ocean, deep, layout, camera, bumps });
  const help = createDolphinHelp();
  const me = new THREE.Vector3();
  let t = 0, heading = 0, thrown = false;
  /** One frame: the ride (if you're on a ski), then the sea as ocean.js runs it. */
  function frame(dt, move = { x: 0, y: 0 }, o = {}) {
    if (skis.riding) {
      player.hooks.ride(dt, { move, run: Boolean(o.run), jump: false });
      if (!skis.riding) thrown = true;
    } else if (o.swimTo) player.pos.lerp(o.swimTo, Math.min(1, dt * 2));
    const swimming = !skis.riding;
    if (skis.riding) heading = skis.hull.yaw;
    const events = help.step(dt, { swimming, off: deep.offAt(player.pos.x, player.pos.z), ski: swimming ? skiGap(bumps.all(), player.pos.x, player.pos.z) : Infinity });
    me.set(player.pos.x, swimming ? WATER_Y - 0.3 : player.pos.y + 0.5, player.pos.z);
    camera.position.set(player.pos.x - Math.sin(heading) * 6, WATER_Y + 3, player.pos.z - Math.cos(heading) * 6);
    t += dt;
    sea.update(dt, t, { reduced: false, under: false, help, events, me, heading, swimming, depth: swimming ? 0.3 : 0 });
  }
  return { entries, player, bumps, skis, sea, help, frame, camera, ski: () => entries.get("jetski:0"), get thrown() { return thrown; }, set heading(v) { heading = v; } };
}

test("riding a jet ski off from beside the helper pod and through where it was: no dolphin is ever solid, they dive clear, you're never thrown off", () => {
  const w = world();
  const dt = 1 / 60;
  // out to sea on ski 0, 230 m out (the deep), and off it into the water beside it
  w.ski().onInteract();
  assert.ok(w.skis.riding);
  Object.assign(w.skis.hull, { x: 0, z: 230, yaw: 0, vx: 0, vz: 0 });
  w.frame(dt);
  w.ski().onInteract();
  assert.equal(w.skis.riding, false);
  // the pod helps you (called: they don't offer by a ski), swimming along beside it: a dolphin on each side
  w.heading = 0;
  assert.ok(w.help.call(true));
  for (let k = 0; k < (DOLPHIN.arrive + 1.5) / dt; k++) w.frame(dt);
  assert.equal(w.sea.podState, "helping");
  // climb back on and go flat out (Shift) straight ahead, then a hard turn back through where the pod was, twice
  w.ski().onInteract();
  assert.ok(w.skis.riding, "on");
  const start = { x: w.skis.hull.x, z: w.skis.hull.z };
  let worst = Infinity, inBumps = 0, frames = 0, went = 0, last = { ...start };
  const legs = [
    [2.5, { x: 0, y: 1 }],
    [1.6, { x: 1, y: 1 }],
    [2.5, { x: 0, y: 1 }],
    [1.6, { x: -1, y: 1 }],
    [2, { x: 0, y: 1 }],
  ];
  for (const [secs, move] of legs)
    for (let s = 0; s < secs; s += dt) {
      w.frame(dt, move, { run: true });
      frames++;
      if (w.bumps.all().some((v) => v.kind === "dolphin" || !BUMP.shapes[v.kind])) inBumps++;
      const h = w.skis.hull;
      if (h) (went += Math.hypot(h.x - last.x, h.z - last.z)), (last = { x: h.x, z: h.z });
      if (!h || w.sea.podState === "away") continue;
      // after the first second on board, no pod dolphin is in the hull's way: well under it, or well off to the side
      if (frames > 60)
        for (const d of w.sea.pod) {
          const gap = Math.hypot(d.x - h.x, d.z - h.z), under = WATER_Y - d.y;
          if (under < BUMP.high + 0.4) worst = Math.min(worst, gap);
        }
    }
  assert.equal(w.thrown, false, "never thrown off");
  assert.ok(w.skis.riding, "still on");
  assert.equal(inBumps, 0, "no dolphin is ever one of the vehicles");
  // (the ride's two hard turns bring it back round: how far it went, not how far it ended from where it started)
  assert.ok(went > 60, `and it really went somewhere (${went.toFixed(0)} m)`);
  assert.ok(worst > 4, `near the surface, no dolphin within 4 m of the hull (nearest ${worst.toFixed(1)} m)`);
});

test("the pod beside you as you climb on: within a second they're down under the hull's way, off its line, and swimming away", () => {
  const w = world();
  const dt = 1 / 60;
  w.ski().onInteract();
  Object.assign(w.skis.hull, { x: 0, z: 260, yaw: 0, vx: 0, vz: 0 });
  w.frame(dt);
  w.ski().onInteract();
  w.help.call(true);
  for (let k = 0; k < (DOLPHIN.arrive + 2) / dt; k++) w.frame(dt);
  assert.equal(w.sea.podState, "helping");
  w.ski().onInteract();
  assert.ok(w.skis.riding);
  for (let k = 0; k < 1 / dt; k++) w.frame(dt, { x: 0, y: 1 }, { run: true });
  const h = w.skis.hull;
  for (const d of w.sea.pod) {
    const under = WATER_Y - d.y, gap = Math.hypot(d.x - h.x, d.z - h.z);
    assert.ok(under > BUMP.high + 0.5 || gap > DOLPHIN.clear * 0.6, `dolphin ${d.i}: ${under.toFixed(1)} m down, ${gap.toFixed(1)} m off`);
  }
  for (let k = 0; k < 2 / dt; k++) w.frame(dt, { x: 0, y: 1 }, { run: true });
  assert.ok(w.sea.pod.every((d) => WATER_Y - d.y > DOLPHIN.under - 0.6), "a couple of seconds on, all of them well down");
  assert.equal(w.thrown, false);
});

test("wild dolphins: one at the surface in a jet ski's way dives and swims square off its line, and never leaps near it; with no rider about, no dodge", () => {
  const w = world();
  const dt = 1 / 30;
  const kind = w.sea.kinds.find((k) => k.sp.id === "dolphin");
  assert.ok(kind && kind.all.length > 0, "the toy sea has wild dolphins");
  const a = kind.all[0];
  // up at the surface, a rider 30 m behind it coming straight at it at 25 m/s
  Object.assign(a, { y: WATER_Y - 0.6, mode: 0, modeT: 0, yaw: 0 });
  const rider = { x: a.x, z: a.z - 30, vx: 0, vz: 25 };
  const cam = w.camera.position;
  let passed = null, leapt = false;
  for (let t = 0; t < 2.4; t += dt) {
    rider.z += rider.vz * dt;
    cam.set(rider.x, WATER_Y + 3, rider.z);
    w.player.pos.copy(cam);
    w.sea.update(dt, t, { reduced: false, under: false, help: w.help, events: [], me: cam, heading: 0, swimming: false, depth: 0, riders: [rider] });
    if (kind.all[0].mode === 2) leapt = true;
    if (passed === null && rider.z >= a.z) passed = { under: WATER_Y - a.y, off: Math.abs(a.x - rider.x) };
  }
  assert.ok(passed, "the ski went by");
  assert.equal(leapt, false, "no leap in front of a jet ski");
  assert.ok(passed.under > BUMP.high + 0.4 || passed.off > 4, `as the ski passed: ${passed.under.toFixed(1)} m down, ${passed.off.toFixed(1)} m off its line`);
  // and with nobody on a jet ski, a dolphin is left to do as it did (no dodge at all)
  assert.equal(skiDodge(a, []), null);
});
