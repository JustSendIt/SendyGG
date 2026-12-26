// Rocket flight and floating down (public/js/meta/player.js): the 3D client's controller run at 60 frames a
// second over a toy world (one square island, a tower whose top is a perch, a Send Block, the void round it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createColliders } from "../../public/js/meta/collide.js";
import { createPlayer, TUNE } from "../../public/js/meta/player.js";
import { RING } from "../../public/js/meta/terrain.js";
import { EDGE, edgeOf } from "../../public/js/meta/edge.js";

// the world's edge round the toy world's centre: how far from its line (0 on it)
const offEdge = (p) => (edgeOf(0, 0).inside(p.x, p.z) ? -1 : 1) * edgeOf(0, 0).nearest(p.x, p.z).d;

const DT = 1 / 60;

function rig() {
  // an island 100 m square round the origin; -z is forward (the camera looks north)
  const layout = { islandAt: (x, z) => (Math.abs(x) < 50 && Math.abs(z) < 50 ? "town" : null), field: (r, x, z) => Math.max(Math.abs(x), Math.abs(z)) - 50, bounds: [-50, -50, 50, 50] };
  const colliders = createColliders(layout);
  colliders.box({ x: 25, z: 25, hw: 4, hd: 4, y0: 0, y1: 10, walk: false, tag: "place:tower" }); // a landmark: a wall, its top a perch
  colliders.box({ x: -20, z: 0, hw: 0.6, hd: 0.6, y0: 4, y1: 5.2, tag: "sendBlock:test" });
  const events = [];
  const bus = { emit: (name, e = {}) => events.push({ name, ...e, p: e.p ? [e.p.x, e.p.y, e.p.z] : null }) };
  const player = createPlayer({ colliders, layout, bus });
  const input = { move: { x: 0, y: 0 }, runNow: false, jump: false, jumpHeld: false, pound: false, descendHeld: false, nitro: false };
  const seen = { maxUp: 0, maxDown: 0, maxH: 0 };
  /** Runs `secs` of frames with these inputs held; until(p) stops early. */
  const run = (secs, held = {}, until = null) => {
    Object.assign(input, held);
    for (let i = 0; i < Math.round(secs / DT); i++) {
      player.update(DT, input, 0);
      input.jump = input.pound = input.nitro = false;
      seen.maxUp = Math.max(seen.maxUp, player.vel.y);
      seen.maxDown = Math.max(seen.maxDown, -player.vel.y);
      seen.maxH = Math.max(seen.maxH, Math.hypot(player.vel.x, player.vel.z));
      if (until?.(player)) return true;
    }
    return false;
  };
  /** One press of jump (held for a frame). */
  const press = () => {
    input.jump = input.jumpHeld = true;
    run(DT);
    input.jumpHeld = false;
  };
  const doubleTap = (gap = 0.15) => {
    press();
    run(gap);
    press();
  };
  const reset = () => Object.assign(seen, { maxUp: 0, maxDown: 0, maxH: 0 });
  const named = (n) => events.filter((e) => e.name === n);
  player.place(0, 0, 0, 0);
  return { player, colliders, input, run, press, doubleTap, reset, seen, events, named };
}

test("flight: a double-tap starts it; Space climbs at 8 m/s; 12 m/s across, 20 blasting off; a double-tap ends it and he floats down at 5.5 m/s; touching down is just a landing", () => {
  const w = rig();
  w.doubleTap();
  assert.equal(w.player.flying, true, "two presses 0.15 s apart start flight");
  assert.equal(w.named("flyStart").length, 1);
  assert.equal(w.named("jump").filter((j) => j.double).length, 0, "the second press is flight, not a double jump");
  // climb to 20 m
  w.reset();
  assert.ok(w.run(6, { jumpHeld: true }, (p) => p.pos.y >= 20), "climbs to 20 m");
  assert.ok(Math.abs(w.seen.maxUp - TUNE.climb) < 0.05, `climbs at ${w.seen.maxUp} m/s`);
  // across: 12 m/s, blasting off 20 (2 s each way, staying over the island); level flight holds its height
  w.reset();
  w.run(0.4, { jumpHeld: false, move: { x: 0, y: 1 } }); // the climb coasts out
  const levelY = w.player.pos.y;
  w.run(1.6);
  assert.ok(Math.abs(w.seen.maxH - TUNE.fly) < 0.05, `flies at ${w.seen.maxH} m/s`);
  w.reset();
  const blasts = w.named("blastOff").length;
  w.run(2, { move: { x: 0, y: -1 }, runNow: true });
  assert.ok(Math.abs(w.seen.maxH - TUNE.flyBoost) < 0.05, `blasts off to ${w.seen.maxH} m/s`);
  assert.equal(w.named("blastOff").length, blasts + 1, "one blast-off as Shift goes down");
  assert.ok(Math.abs(w.player.pos.y - levelY) < 0.15, `level flight holds its height (${w.player.pos.y} vs ${levelY})`);
  w.run(2, { move: { x: 0, y: 0 }, runNow: false });
  assert.ok(w.player.state.speed < 0.5, "drifts to a stop with nothing pressed");
  // double-tap again: he floats down, never faster than the float
  w.reset();
  w.doubleTap();
  assert.equal(w.player.flying, false);
  assert.equal(w.player.floating, true);
  assert.ok(w.run(10, {}, (p) => p.grounded), "comes down");
  assert.ok(w.seen.maxDown <= TUNE.float + 1e-6, `falls at most ${w.seen.maxDown} m/s`);
  const land = w.named("land").at(-1);
  assert.ok(land.impact <= 0.26 && !land.pound, `a soft landing (impact ${land.impact})`);
  assert.equal(w.named("respawn").length, 0);
});

test("flight: descending onto the ground lands him and ends the flight; low down the world's edge (the ridge tops) holds", () => {
  const w = rig();
  w.doubleTap();
  w.run(12, { jumpHeld: true }, (p) => p.pos.y >= 40);
  assert.ok(w.run(100, { jumpHeld: false, move: { x: 0, y: 1 }, runNow: true }, (p) => offEdge(p.pos) > -1e-3), "flies out to the edge");
  w.run(1);
  assert.ok(Math.abs(offEdge(w.player.pos)) < 1e-5 && w.player.pos.z < -900, `stops at the world's edge, on the ridge tops (${w.player.pos.z})`);
  w.run(100, { move: { x: 0, y: -1 } }, (p) => p.pos.z > -10);
  w.reset();
  assert.ok(w.run(12, { move: { x: 0, y: 0 }, runNow: false, descendHeld: true }, (p) => p.grounded), "comes down with C held");
  assert.ok(w.seen.maxDown <= TUNE.descend + 1e-6);
  assert.equal(w.player.flying, false, "touching down ends the flight");
  const land = w.named("land").at(-1);
  assert.equal(land.flew, true);
  assert.ok(land.impact < 0.4, `impact ${land.impact}`);
  assert.equal(w.named("flyStop").at(-1).landed, true);
});

test("space: the thin air speeds climbs to 28 m/s; the ceiling is y 1400; under the edge's top the ridge tops hold, over it the ring's border; coming down out past the edge holds you up at its top; a fall from space comes down fast, then floats", () => {
  const w = rig();
  w.doubleTap();
  w.reset();
  assert.ok(w.run(150, { jumpHeld: true }, (p) => p.pos.y >= TUNE.ceiling - 0.05), `climbs to the ceiling (y ${w.player.pos.y})`);
  assert.ok(w.seen.maxUp <= TUNE.thinClimb + 1e-6 && w.seen.maxUp > TUNE.thinClimb - 0.05, `climbs at up to ${w.seen.maxUp} m/s in the thin air`);
  w.run(2, { jumpHeld: true });
  assert.ok(w.player.pos.y <= TUNE.ceiling && w.player.pos.y > TUNE.ceiling - 0.05, `eases in under the ceiling (${w.player.pos.y})`);
  // down to 200 m, then out: the same edge as low down (under its top, a wall on the ridge tops, sliding along it)
  w.reset();
  w.run(120, { jumpHeld: false, descendHeld: true }, (p) => p.pos.y <= 200);
  assert.ok(w.seen.maxDown <= TUNE.thinClimb + 1e-6, `descends at up to ${w.seen.maxDown} m/s`);
  w.input.descendHeld = false;
  assert.ok(w.run(100, { move: { x: 0, y: 1 }, runNow: true }, (p) => offEdge(p.pos) > -1e-3), "out to the edge at 200 m");
  w.run(1);
  assert.ok(Math.abs(offEdge(w.player.pos)) < 1e-5, `held at the edge at 200 m (${w.player.pos.z})`);
  // over its top: out to the ring's border (round the moon), a round wall there
  w.run(90, { move: { x: 0, y: 0 }, runNow: false, jumpHeld: true }, (p) => p.pos.y >= EDGE.top + 60);
  w.input.jumpHeld = false;
  w.run(300, { move: { x: 0, y: 1 }, runNow: true }, (p) => Math.abs(Math.hypot(p.pos.x, p.pos.z) - RING.border) < 1e-6);
  w.run(1, { move: { x: 0, y: 1 }, runNow: true });
  assert.ok(Math.abs(Math.hypot(w.player.pos.x, w.player.pos.z) - RING.border) < 1e-6, `out to the border at ${w.player.pos.z}`);
  // coming down out there: held up at the edge's top, still flying (never down onto the far sides)
  w.run(20, { move: { x: 0, y: 0 }, runNow: false, descendHeld: true });
  assert.ok(Math.abs(w.player.pos.y - EDGE.top) < 1e-6 && w.player.flying, `held up at ${EDGE.top} m out past the edge (y ${w.player.pos.y})`);
  // and stopping flying out there: he floats down onto the top, and it holds him up again
  w.input.descendHeld = false;
  w.doubleTap();
  w.run(3, {});
  assert.ok(w.player.flying && Math.abs(w.player.pos.y - EDGE.top) < 0.5, `caught at the top again (y ${w.player.pos.y}, flying ${w.player.flying})`);
  w.run(330, { move: { x: 0, y: -1 }, runNow: true }, (p) => p.pos.z > -40); // back in over the edge
  assert.ok(w.run(90, { move: { x: 0, y: 0 }, runNow: false, descendHeld: true }, (p) => p.grounded), "back in, all the way down");
  assert.ok(Math.abs(w.player.pos.z) < 50, "on the island");
  w.input.descendHeld = false;
  // a long fall from high up: fast through the thin air, the gentle float near the ground
  w.player.place(0, 0, 0, 0);
  w.doubleTap();
  w.run(40, { jumpHeld: true, move: { x: 0, y: 0 } }, (p) => p.pos.y >= 400);
  w.input.jumpHeld = false;
  w.doubleTap();
  assert.equal(w.player.flying, false);
  w.reset();
  w.run(60, {}, (p) => p.pos.y < 30);
  assert.ok(w.seen.maxDown > TUNE.thinClimb - 1 && w.seen.maxDown <= TUNE.thinClimb + 1e-6, `falls from space at ${w.seen.maxDown} m/s`);
  w.reset();
  assert.ok(w.run(20, {}, (p) => p.grounded), "and lands");
  assert.ok(w.seen.maxDown <= TUNE.float + 1.5, `slowed to the float near the ground (${w.seen.maxDown} m/s)`);
  assert.equal(w.named("respawn").length, 0);
});

test("space: low gravity (the moon's) jumps higher; a launch pad's blast holds him straight up at its speed until it's let go", () => {
  const w = rig();
  const apex = () => {
    let top = 0;
    w.press();
    w.run(4, { jumpHeld: true }, (p) => ((top = Math.max(top, p.pos.y)), p.grounded && top > 0.5));
    w.input.jumpHeld = false;
    return top;
  };
  const earth = apex();
  w.player.gravityScale = 0.35;
  const moon = apex();
  w.player.gravityScale = 1;
  assert.ok(moon > earth * 2.4, `the moon's jump (${moon.toFixed(2)} m) beats the islands' (${earth.toFixed(2)} m)`);
  w.player.place(0, 0, 0, 0);
  w.player.fly(true);
  w.player.launch(100);
  w.reset();
  w.run(2);
  assert.ok(Math.abs(w.player.vel.y - 100) < 1e-6 && w.player.pos.y > 190, `blasting up (${w.player.vel.y} m/s, y ${w.player.pos.y})`);
  assert.ok(w.seen.maxH < 0.01, "straight up");
  w.player.launch(0);
  w.run(1);
  assert.ok(w.player.vel.y < 40, "let go, the flight takes over");
  assert.equal(w.player.flying, true);
});

test("flight: a slow second press is still a double jump; a hop and a double jump fall as they always did", () => {
  const w = rig();
  w.reset();
  w.input.jump = true;
  w.run(0.3, { jumpHeld: true }); // a full jump
  w.run(0.15, { jumpHeld: false });
  assert.equal(w.player.grounded, false);
  w.press();
  assert.equal(w.player.flying, false, "0.45 s apart is not a double-tap");
  assert.equal(w.named("jump").filter((j) => j.double).length, 1, "it's a double jump");
  assert.ok(w.run(3, {}, (p) => p.grounded));
  assert.equal(w.player.state.floating, false, "a double jump never floats");
  assert.ok(w.seen.maxDown > TUNE.float + 3, `it falls like before (${w.seen.maxDown} m/s)`);
  // a plain hop
  w.reset();
  w.press();
  assert.ok(w.run(3, {}, (p) => p.grounded));
  assert.equal(w.player.state.floating, false);
  assert.ok(w.seen.maxDown > TUNE.float, `a hop lands at ${w.seen.maxDown} m/s, unchanged`);
  assert.equal(w.named("flyStart").length, 0);
});

test("floating: off an island's edge he drifts down at 5.5 m/s, the rock face stops him, a double-tap flies him back; without one he respawns below the kill plane", () => {
  const w = rig();
  w.player.place(45, 0, 0, Math.PI / 2);
  w.reset();
  assert.ok(w.run(3, { move: { x: 1, y: 0 } }, (p) => p.pos.y < -3), "walks off the edge");
  assert.equal(w.player.floating, true);
  assert.ok(w.seen.maxDown <= TUNE.float + 1e-6, `drifts down at ${w.seen.maxDown} m/s`);
  // steer back under the rim: the island's rock stops him
  w.run(1.5, { move: { x: -1, y: 0 } });
  assert.ok(w.player.pos.x >= 50 - 1e-6, `the rock face holds (x ${w.player.pos.x})`);
  // fly back up and home
  w.doubleTap();
  assert.equal(w.player.flying, true);
  assert.ok(w.run(4, { jumpHeld: true, move: { x: 0, y: 0 } }, (p) => p.pos.y > 2));
  w.run(2, { jumpHeld: false, move: { x: -1, y: 0 } });
  assert.ok(w.player.pos.x < 45, "back over the island");
  assert.ok(w.run(6, { descendHeld: true, move: { x: 0, y: 0 } }, (p) => p.grounded));
  w.input.descendHeld = false;
  assert.equal(w.named("respawn").length, 0);
  // off the edge again, no flying: a gentle float, then the usual respawn under the kill plane
  w.player.place(45, 0, 0, Math.PI / 2);
  w.run(2, { move: { x: 1, y: 0 } }, (p) => !p.grounded && p.pos.x > 50.5);
  w.reset();
  assert.ok(w.run(8, { move: { x: 0, y: 0 } }, () => w.named("respawn").length > 0), "respawns");
  assert.ok(w.seen.maxDown <= TUNE.float + 1e-6);
  assert.ok(w.player.grounded && w.player.pos.y === 0 && Math.abs(w.player.pos.x) < 50, "at a safe spot on the island");
});

test("perching: coming down onto a landmark lands on its top (no shove sideways); stepping off floats; Send Blocks still bump from below in flight", () => {
  const w = rig();
  w.player.place(25, 0, 16, 0);
  w.doubleTap();
  w.run(3, { jumpHeld: true }, (p) => p.pos.y > 13);
  w.run(4, { jumpHeld: false, move: { x: 0, y: -0.3 } }, (p) => p.pos.z > 23); // gently over the roof
  w.run(1, { move: { x: 0, y: 0 } });
  assert.ok(w.run(4, { descendHeld: true }, (p) => p.grounded), "lands");
  w.input.descendHeld = false;
  assert.ok(Math.abs(w.player.pos.y - 10) < 1e-6, `on the roof (y ${w.player.pos.y})`);
  assert.ok(Math.abs(w.player.pos.x - 25) < 4 && Math.abs(w.player.pos.z - 25) < 4, "not shoved off it");
  assert.equal(w.player.state.roof, true);
  assert.equal(w.player.floating, true, "perched: hovering on his flame");
  // step off: a gentle float down to the ground
  w.reset();
  assert.ok(w.run(6, { move: { x: 0, y: 1 } }, (p) => !p.grounded));
  assert.ok(w.run(6, { move: { x: 0, y: 0 } }, (p) => p.grounded));
  assert.ok(w.seen.maxDown <= TUNE.float + 1e-6 && w.player.pos.y === 0);
  // skimming: flying level into a roof a little above his feet rides up over it, still flying
  w.player.place(25, 0, 12, 0);
  w.doubleTap();
  w.run(3, { jumpHeld: true }, (p) => p.pos.y > 8.65); // letting go, he coasts up about a metre
  w.run(1.2, { jumpHeld: false, move: { x: 0, y: -1 } }, (p) => p.pos.z > 20.5); // (moving: no sinking)
  assert.ok(w.player.pos.y > 9.5 && w.player.pos.y < 10, `level, just under the roof's height (${w.player.pos.y})`);
  w.run(1.2, {}, (p) => p.pos.z > 25);
  assert.equal(w.player.flying, true, "still flying over the roof");
  assert.ok(Math.abs(w.player.pos.y - 10) < 1e-6, `riding over it (${w.player.pos.y})`);
  w.run(1, { move: { x: 0, y: 0 } });
  w.doubleTap();
  w.run(4, {}, (p) => p.grounded);
  // a Send Block from below, in flight: one bump and a bounce, not a buzz
  w.player.place(-20, 0, 0, 0);
  w.doubleTap();
  const before = w.named("headBump").length;
  w.run(1, { jumpHeld: true });
  w.input.jumpHeld = false;
  const bumps = w.named("headBump").slice(before);
  assert.ok(bumps.length >= 1 && bumps.length <= 3, `${bumps.length} bumps in a second of climbing`);
  assert.equal(bumps[0].tag, "sendBlock:test");
});

test("flight: with nothing pressed he sinks gently (eased in, 2 m/s); any input stops it at once; C still comes down fast; the touchdown is soft", () => {
  const w = rig();
  w.doubleTap();
  w.run(4, { jumpHeld: true }, (p) => p.pos.y > 12);
  w.input.jumpHeld = false;
  // let go of everything: no hanging still, a gentle sink that eases in
  w.run(0.4, { move: { x: 1, y: 0 } }); // (the climb coasting out, moving: no sink yet)
  w.input.move = { x: 0, y: 0 };
  const y0 = w.player.pos.y;
  w.reset();
  w.run(0.25);
  assert.ok(-w.player.vel.y < TUNE.sink * 0.6, `easing in (${w.player.vel.y} m/s after a quarter second)`);
  w.run(1);
  assert.ok(Math.abs(w.player.vel.y + TUNE.sink) < 0.01, `sinking at ${-w.player.vel.y} m/s`);
  assert.ok(w.seen.maxDown <= TUNE.sink + 1e-6 && w.player.pos.y < y0 - 0.8, "gently, and below where he let go");
  assert.equal(w.player.state.sinking, true);
  assert.equal(w.player.flying, true, "still flying");
  // movement stops it at once (one frame's acceleration, then level)
  w.run(0.1, { move: { x: 1, y: 0 } });
  assert.ok(Math.abs(w.player.vel.y) < 1e-6 && !w.player.state.sinking, "a move stops the sink");
  w.run(1.2, { move: { x: 0, y: 0 } });
  assert.ok(w.player.vel.y < -1, "sinking again");
  w.run(0.1, { jumpHeld: true });
  assert.ok(w.player.vel.y > 0, "Space climbs out of it");
  w.run(1.3, { jumpHeld: false });
  w.input.nitro = true;
  w.run(0.1);
  assert.ok(Math.abs(w.player.vel.y) < 1e-6, "nitro stops it too");
  w.run(0.5); // (and is out again: moving nowhere)
  // C is still the fast way down
  w.reset();
  w.run(0.5, { descendHeld: true });
  assert.ok(Math.abs(w.seen.maxDown - TUNE.descend) < 0.01);
  w.input.descendHeld = false;
  // left alone it sinks all the way down, and touching down is a soft landing that ends the flight
  w.run(0.5);
  w.reset();
  assert.ok(w.run(30, {}, (p) => p.grounded), "sinks down to the ground");
  const land = w.named("land").at(-1);
  assert.ok(land.flew && land.impact < 0.1, `a soft touchdown (impact ${land.impact})`);
  assert.equal(w.player.flying, false);
  assert.ok(w.seen.maxDown <= TUNE.sink + 1e-6);
});

test("nitro: a press gives more speed than anything (14 m/s on foot, 30 flying; Shift doesn't stack): on foot 3 s, then 5 s to recharge, where a press is only a soft 'not ready'", () => {
  const w = rig();
  const nitro = () => (w.input.nitro = true);
  // on foot: running is 8.8; nitro 14, Shift held or not
  w.reset();
  w.run(1, { move: { x: 0, y: 1 }, runNow: true });
  assert.ok(Math.abs(w.seen.maxH - TUNE.run) < 0.01);
  nitro();
  w.run(DT);
  assert.equal(w.named("nitroStart").length, 1);
  assert.ok(w.player.state.speed > TUNE.run + 3, `a kick you can feel (${w.player.state.speed} m/s in one frame)`);
  w.reset();
  w.run(1.5);
  assert.ok(Math.abs(w.seen.maxH - TUNE.nitroWalk) < 0.01, `nitro on foot: ${w.seen.maxH} m/s (Shift held)`);
  assert.ok(w.player.nitro.active > 1.4 && w.player.nitro.active < 1.6);
  // a press while it burns does nothing
  nitro();
  w.run(DT);
  assert.equal(w.named("nitroStart").length, 1);
  assert.equal(w.named("nitroNotReady").length, 0);
  w.run(1.6, { move: { x: 0, y: -1 } });
  assert.equal(w.named("nitroEnd").length, 1, "it lasts 3 s");
  assert.ok(Math.abs(w.player.nitro.cool - TUNE.nitroCool) < 0.2, `recharging (${w.player.nitro.cool} s to go)`);
  w.run(0.5);
  assert.ok(Math.abs(w.player.state.speed - TUNE.run) < 0.01, "back to running");
  // recharging: a press is a soft "not ready", nothing more
  nitro();
  w.run(DT);
  assert.equal(w.named("nitroStart").length, 1);
  assert.equal(w.named("nitroNotReady").length, 1);
  assert.ok(w.named("nitroNotReady")[0].left > 4);
  w.run(4.6, { move: { x: 0, y: 0 }, runNow: false });
  assert.equal(w.named("nitroReady").length, 1, "ready again 5 s after it ended");
  assert.equal(w.player.nitro.ready, true);
  // flying: the blast-off is 20, nitro 30, Shift or not
  w.doubleTap();
  w.run(0.6, { jumpHeld: true });
  w.reset();
  w.run(1.5, { jumpHeld: false, move: { x: 1, y: 0 }, runNow: true });
  assert.ok(Math.abs(w.seen.maxH - TUNE.flyBoost) < 0.01);
  nitro();
  w.reset();
  w.run(1.5);
  assert.equal(w.named("nitroStart").length, 2);
  assert.equal(w.named("nitroStart").at(-1).flying, true);
  assert.ok(Math.abs(w.seen.maxH - TUNE.nitroFly) < 0.01, `nitro flying: ${w.seen.maxH} m/s`);
  assert.ok(TUNE.nitroFly >= TUNE.flyBoost * 1.5 && TUNE.nitroWalk >= TUNE.run * 1.55);
});

test("nitro in flight never runs out: it burns till you stop moving, and a press lights it again at once (no recharge, even one begun on foot)", () => {
  const w = rig();
  const nitro = () => (w.input.nitro = true);
  // spent on foot, and recharging…
  w.input.move.y = 1;
  nitro();
  w.run(3.2);
  assert.ok(w.player.nitro.cool > 4);
  // …then up: ready there at once, and on for a minute
  w.input.move.y = 0;
  w.doubleTap();
  w.run(0.5, { jumpHeld: true });
  w.input.jumpHeld = false;
  nitro();
  w.input.move.x = 1;
  w.reset();
  w.run(60, {}, (p) => ((p.pos.x = 0), false)); // (held over the island: the world is 100 m here)
  assert.equal(w.player.flying, true);
  assert.equal(w.named("nitroStart").length, 2);
  assert.equal(w.named("nitroEnd").length, 1, "only the one on foot ended");
  assert.equal(w.player.nitro.active, TUNE.nitro, "still full after a minute");
  assert.ok(Math.abs(w.seen.maxH - TUNE.nitroFly) < 0.01);
  // a change of hands (a moment with nothing held) keeps it
  w.input.move.x = 0;
  w.run(TUNE.nitroStill * 0.6);
  w.input.move.y = 1;
  w.run(1);
  assert.ok(w.player.nitro.active > 0);
  // climbing straight up is moving; letting go of everything ends it, with nothing to wait for
  w.input.move.y = 0;
  w.run(1, { jumpHeld: true });
  assert.ok(w.player.nitro.active > 0);
  w.run(TUNE.nitroStill + 0.1, { jumpHeld: false });
  assert.equal(w.player.nitro.active, 0);
  assert.equal(w.named("nitroEnd").length, 2);
  assert.equal(w.player.nitro.ready, true, "ready again at once");
  nitro();
  w.run(0.2, { move: { x: 0, y: 1 } });
  assert.equal(w.named("nitroStart").length, 3);
  assert.equal(w.named("nitroNotReady").length, 0);
  // touching down with it on: what's left is a run's
  w.player.fly(false);
  w.run(30, { move: { x: 0, y: 0 } });
  assert.equal(w.player.nitro.active, 0);
});

test("zero gravity (the Holo Moon's Zero-G): a jump floats you up and you coast to a hover; jump held rises and ⤓ sinks at 5 m/s; a pound still dives; gravity back and you come down", () => {
  const w = rig();
  w.player.gravityScale = 0;
  w.press();
  w.run(6);
  const hover = w.player.pos.y;
  assert.ok(hover > 5 && hover < 25, `a jump floats you up a way (${hover.toFixed(1)} m)`);
  assert.ok(Math.abs(w.player.vel.y) < 0.2, "and you coast to a hover");
  assert.equal(w.player.grounded, false);
  assert.equal(w.player.floating, true, "floating (anim 7: others see you float, and dance over the floor)");
  w.run(3);
  assert.ok(Math.abs(w.player.pos.y - hover) < 0.5, "a hover stays put");
  w.reset();
  w.run(4, { jumpHeld: true });
  assert.ok(Math.abs(w.player.vel.y - TUNE.zeroG) < 0.1 && w.seen.maxUp <= TUNE.zeroG + 0.01, "jump held rises at 5 m/s, no faster");
  const high = w.player.pos.y;
  w.reset();
  assert.ok(w.run(30, { jumpHeld: false, descendHeld: true }, (p) => p.grounded), "⤓ held sinks you back to the ground");
  assert.ok(w.seen.maxDown <= TUNE.zeroG + 0.01, "at 5 m/s");
  assert.ok(high > hover + 15);
  w.input.descendHeld = false;
  // a pound from a hover still dives you down, fast
  w.press();
  w.run(3);
  w.reset();
  w.run(0.5, { pound: true });
  assert.ok(w.run(2, {}, (p) => p.grounded) || w.player.grounded, "a pound brings you down");
  assert.ok(w.seen.maxDown > 20, "fast");
  // gravity back (out of the club, or Zero-G off): you come down
  w.press();
  w.run(2);
  w.player.gravityScale = 0.35;
  assert.ok(w.run(20, {}, (p) => p.grounded), "with gravity back you come down");
});
