// The sea between the islands (UNIVERSE.md §4 "The sea", §6): the world server's swim codes and limits
// (game/meta/sea.mjs in world.mjs), and the client's swimming (public/js/meta/swim.js over player.js) run at 60
// frames a second over a toy world: one square island whose ground is y 0 and whose rock is solid to 3.75 m
// under it, flat water at the sea's level, sand at -21.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANIMS, LIMITS, createWorld } from "../world.mjs";
import { SEA, isSwim, seaAnim } from "../sea.mjs";
import { createColliders } from "../../public/js/meta/collide.js";
import { createPlayer, TUNE } from "../../public/js/meta/player.js";
import { createSwim, SWIM } from "../../public/js/meta/swim.js";
import { WATER_Y, WAVES, rockLevel, seabedAt, waveHeight } from "../../public/js/meta/waves.js";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { readFileSync } from "node:fs";
import { personaText } from "../npc/brain.mjs";

const NPCS = JSON.parse(readFileSync(new URL("../npcs.json", import.meta.url), "utf8")).npcs;

// --- the server ----------------------------------------------------------------------------------------------
function world() {
  const clock = clockAt();
  const s = store(clock);
  const w = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, log: () => {}, limits: { helloMs: 60_000 }, random: () => 0.5 });
  async function join(account, p = [0, 0, 0]) {
    const ws = fakeSocket();
    const pl = await w.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region: "town", p, ry: 0 });
    return { ws, pl };
  }
  return { clock, w, join, done: () => (w.stop(), s.close()) };
}
/** Moves player `a` along at `fps` moves a second for `secs`, by (vx, vy, vz) m/s, with code `code`. */
function swimAlong(r, a, secs, [vx, vy, vz], code, fps = 15) {
  let [x, y, z] = a.pl.p;
  for (let i = 0; i < Math.round(secs * fps); i++) {
    r.clock.advance(1000 / fps);
    x += vx / fps;
    y += vy / fps;
    z += vz / fps;
    a.ws.msg({ t: "mv", p: [Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(z * 100) / 100], ry: 0, a: code });
  }
}

test("sea: the server's water is the client's; swim codes are 10 tread, 11 swim, 12 dive", () => {
  assert.deepEqual(ANIMS.slice(10, 13), ["tread", "swim", "dive"]);
  assert.equal(SEA.surface, WATER_Y, "game/meta/sea.mjs and public/js/meta/waves.js agree on the sea's level");
  const crest = WAVES.reduce((s, w) => s + w.amp, 0);
  assert.ok(SEA.waves > crest, `the server's margin (${SEA.waves}) is over the highest crest (${crest.toFixed(2)})`);
  assert.ok([10, 11, 12].every(isSwim) && ![0, 3, 9, 13, 10.5].some(isSwim));
  assert.equal(seaAnim(12, [0, -9, 0]), 12);
  assert.equal(seaAnim(11, [0, 0, 0]), 0, "a swim from feet on an island's ground reads as idle");
  assert.equal(seaAnim(6, [0, 0, 0]), 6);
});

test("sea: swimmers go out as swimmers; a dive to the seabed is never clamped or held up; a swim code on land reads as idle", async () => {
  const r = world();
  try {
    const a = await r.join(7, [0, -3.2, 0]);
    const b = await r.join(8);
    // treading water, then swimming along at a sprint, then diving down to the sand at 3.2 m/s
    swimAlong(r, a, 1, [0, 0, 0], 10);
    r.w.tick();
    assert.equal(b.ws.last("st").s.find((x) => x[0] === a.pl.id)[5], 10);
    swimAlong(r, a, 2, [5.4, 0, 0], 11);
    swimAlong(r, a, 5.5, [0, -3.2, 0], 12);
    assert.equal(a.ws.of("err").length, 0, "no swim is clamped");
    assert.ok(a.pl.p[1] < -19, `down at the sand (${a.pl.p[1]})`);
    r.w.tick();
    const row = b.ws.last("st").s.find((x) => x[0] === a.pl.id);
    assert.equal(row[5], 12, "the others see a diver");
    assert.ok(row[2] < -19, "and where it is: no floor holds it up");
    // the torpedo dash (10 m/s for 1.3 s) passes too
    swimAlong(r, a, 1.3, [10, 0, 0], 12);
    assert.equal(a.ws.of("err").length, 0, "the dash is never clamped");
    // back on land, a swim code is idle
    r.clock.advance(2000);
    a.ws.msg({ t: "region", region: "town" });
    a.ws.msg({ t: "mv", p: [0, 0, 0], ry: 0, a: 11 });
    r.w.tick();
    assert.equal(b.ws.last("st").s.find((x) => x[0] === a.pl.id)[5], 0);
  } finally {
    r.done();
  }
});

test("sea: swim after swim may not go faster than 18 m/s across; a dive in from flight keeps the world's limit", async () => {
  const r = world();
  try {
    const a = await r.join(7, [0, -3.2, 0]);
    swimAlong(r, a, 0.2, [0, 0, 0], 11);
    // 25 m/s "swimming" for a second is clamped (the world's 40 would have let it through)
    r.clock.advance(1000);
    a.ws.msg({ t: "mv", p: [a.pl.p[0] + 25, -3.2, 0], ry: 0, a: 11 });
    const e = a.ws.last("err");
    assert.equal(e?.code, "clamped");
    assert.ok(e.p[0] - 0 <= SEA.maxSwim + LIMITS.slack + 0.01, `kept at ${e.p[0]}`);
    a.ws.clear();
    // flying at nitro's 30 m/s and splashing down: the first swim after a flight is held to the world's limit only
    const f = await r.join(9, [100, 10, 0]);
    swimAlong(r, f, 1, [30, -6, 0], 9);
    swimAlong(r, f, 0.2, [25, -10, 0], 12);
    assert.equal(f.ws.of("err").length, 0, "the plunge in from flight isn't clamped");
  } finally {
    r.done();
  }
});

// --- the client: swimming over a toy world ------------------------------------------------------------------------
const DT = 1 / 60;
function rig() {
  const layout = { islandAt: (x, z) => (Math.abs(x) < 50 && Math.abs(z) < 50 ? "town" : null), field: (r, x, z) => Math.max(Math.abs(x), Math.abs(z)) - 50, bounds: [-50, -50, 50, 50], regionIds: ["town"] };
  const colliders = createColliders(layout);
  const events = [];
  const bus = { emit: (name, e = {}) => events.push({ name, ...e, p: e.p ? [e.p.x, e.p.y, e.p.z] : null }) };
  const player = createPlayer({ colliders, layout, bus });
  const fieldMin = (x, z) => layout.field("town", x, z);
  const ocean = {
    surfaceAt: () => WATER_Y,
    seabedAt: () => -21,
    fieldMin,
    rockAt: (x, y, z, pad = 0) => {
      const lv = rockLevel(y);
      return lv !== null && fieldMin(x, z) < lv + pad;
    },
  };
  let talking = false;
  const swim = createSwim({ player, ocean, colliders, layout, bus, talking: () => talking });
  const input = { move: { x: 0, y: 0 }, runNow: false, jump: false, jumpHeld: false, pound: false, descendHeld: false, nitro: false };
  const seen = { maxH: 0, sumH: 0, n: 0, minY: Infinity, floated: false, respawned: false };
  let clock = 0;
  const run = (secs, held = {}, until = null) => {
    Object.assign(input, held);
    for (let i = 0; i < Math.round(secs / DT); i++) {
      clock += DT;
      player.update(DT, input, 0);
      input.jump = input.pound = input.nitro = false;
      const h = Math.hypot(player.vel.x, player.vel.z);
      seen.maxH = Math.max(seen.maxH, h);
      seen.sumH += h;
      seen.n++;
      seen.minY = Math.min(seen.minY, player.pos.y);
      if (player.floating) seen.floated = true;
      if (until?.(player)) return true;
    }
    return false;
  };
  const press = () => {
    input.jump = input.jumpHeld = true;
    input.jumpAt = clock;
    run(DT);
    input.jumpHeld = false;
  };
  const reset = () => Object.assign(seen, { maxH: 0, sumH: 0, n: 0, minY: Infinity });
  const named = (n) => events.filter((e) => e.name === n);
  player.place(40, 0, 0, Math.PI / 2);
  return { player, swim, input, run, press, reset, seen, named, setTalking: (v) => (talking = v) };
}
/** Puts the swimmer in open water east of the island (the camera looks north: +x is the stick's right). */
function inWater(w, x = 70) {
  w.player.place(x, WATER_Y - 1, 0, Math.PI / 2);
  w.player.state.grounded = false;
  w.run(2);
  assert.equal(w.swim.swimming, true);
}

test("swim: walking off an island's edge drops you in the sea (no float, no respawn), with a splash", () => {
  const w = rig();
  assert.ok(w.run(8, { move: { x: 1, y: 0 } }, () => w.swim.swimming), "walks east off the edge into the water");
  assert.equal(w.seen.floated, false, "the sea is right under the edge: never a long fall");
  assert.equal(w.named("respawn").length, 0);
  const s = w.named("swimStart");
  assert.equal(s.length, 1);
  assert.ok(s[0].impact > 0.2, `it splashes (${s[0].impact})`);
  w.run(3, { move: { x: 0, y: 0 } });
  const c = w.player.pos.y + SWIM.centre;
  assert.ok(Math.abs(c - (WATER_Y - SWIM.tread)) < 0.12, `treading water: the centre floats ${(WATER_Y - c).toFixed(2)} m under`);
  assert.equal(w.player.state.swim, 1, "code 10: treading");
});

test("swim: strokes at 3.2 m/s (5.4 with Shift), 3.0 under; dive at 3.2, rise at 2.8; buoyancy brings you up", () => {
  const w = rig();
  inWater(w);
  w.run(2, { move: { x: 0, y: 1 } });
  w.reset();
  w.run(4);
  const avg = w.seen.sumH / w.seen.n;
  assert.ok(Math.abs(avg - SWIM.speed) < 0.35, `swims at ${avg.toFixed(2)} m/s on average`);
  assert.ok(w.seen.maxH > avg * 1.03, "each stroke surges");
  assert.equal(w.player.state.swim, 2, "code 11: swimming at the surface");
  w.run(2, { runNow: true });
  w.reset();
  w.run(3);
  assert.ok(Math.abs(w.seen.sumH / w.seen.n - SWIM.sprint) < 0.45, `sprints at ${(w.seen.sumH / w.seen.n).toFixed(2)} m/s`);
  // dive
  w.run(0.1, { runNow: false, move: { x: 0, y: 0 }, descendHeld: true });
  const y0 = w.player.pos.y;
  w.run(2);
  const vDive = (y0 - w.player.pos.y) / 2;
  assert.ok(vDive > SWIM.dive * 0.8 && vDive < SWIM.dive * 1.05, `dives at about ${vDive.toFixed(2)} m/s`);
  assert.equal(w.player.state.swim, 3, "code 12: under");
  assert.ok(w.swim.under);
  w.run(1, { move: { x: 0, y: 1 } });
  w.reset();
  w.run(3);
  assert.ok(Math.abs(w.seen.sumH / w.seen.n - SWIM.under) < 0.35, `swims under at ${(w.seen.sumH / w.seen.n).toFixed(2)} m/s`);
  // rise, then let go: up to the surface by itself
  w.run(0.1, { move: { x: 0, y: 0 }, descendHeld: false, jumpHeld: true });
  const y1 = w.player.pos.y;
  w.run(1);
  assert.ok(w.player.pos.y - y1 > SWIM.rise * 0.7, "rises");
  w.run(0.1, { jumpHeld: false });
  assert.ok(w.run(30, {}, () => !w.swim.under), "buoyancy floats you back up");
  assert.ok(w.named("swimSurface").length >= 1);
});

test("swim: the seabed and the islands' rock hold you; the sand is never under the kill plane", () => {
  const w = rig();
  inWater(w, 70);
  w.run(12, { descendHeld: true });
  assert.ok(w.player.pos.y + SWIM.centre >= -21 + SWIM.floorPad - 0.01, "on the sand, not in it");
  assert.ok(w.player.pos.y > TUNE.killY, "a diver never reaches the kill plane");
  assert.equal(w.named("respawn").length, 0);
  // swim west under the island at -10: the second tier's rock (field < -12.4) stops you
  w.run(1, { descendHeld: false, jumpHeld: false });
  w.player.pos.set(70, -10 - SWIM.centre, 0);
  w.run(25, { move: { x: -1, y: 0 }, jumpHeld: false }, () => false);
  const c = w.player.pos.y + SWIM.centre;
  const f = w.player.pos.x - 50;
  const lv = rockLevel(c);
  assert.ok(lv === null || f >= lv + SWIM.radius - 0.05, `held out of the rock (field ${f.toFixed(2)} at y ${c.toFixed(2)}, rock inside ${lv})`);
});

test("swim: 30 s of air under; out of it you're pushed up, never hurt, and get it back at the surface", () => {
  const w = rig();
  inWater(w);
  w.run(4, { descendHeld: true });
  w.run(0.1, { descendHeld: false, move: { x: 0, y: 0 } });
  const y = w.player.pos.y;
  // keep down at the sand (as if holding C) until the air runs out
  assert.ok(w.run(40, { descendHeld: true }, () => w.swim.outOfBreath), "the air runs out");
  assert.equal(w.named("breathLow").length, 1);
  assert.equal(w.named("breathOut").length, 1);
  assert.ok(w.player.pos.y <= y + 0.5);
  assert.ok(w.run(12, { descendHeld: true }, () => !w.swim.under), "pushed up to the surface even holding dive");
  assert.ok(w.run(3, { descendHeld: false }, () => !w.swim.outOfBreath), "and the push ends once you've caught your breath");
  assert.ok(w.run(5, {}, () => w.swim.breath > 0.99), "the air refills at the surface");
  assert.equal(w.named("respawn").length, 0);
  // talking to a sea NPC: it shares its air
  w.run(4, { descendHeld: true });
  w.setTalking(true);
  const b = w.swim.breath;
  w.run(5, { descendHeld: false });
  assert.ok(w.swim.breath >= b, "no air lost while you talk");
});

test("swim: push into an island's edge at the surface (or press jump at it) and you climb out onto the ground", () => {
  const w = rig();
  inWater(w, 54);
  assert.ok(w.run(6, { move: { x: -1, y: 0 } }, () => w.player.grounded), "swims west into the rock and climbs out");
  assert.equal(w.swim.swimming, false);
  assert.ok(Math.abs(w.player.pos.y) < 0.01 && w.player.pos.x < 50, `standing on the island (${w.player.pos.x.toFixed(2)}, ${w.player.pos.y.toFixed(2)})`);
  assert.equal(w.named("swimClimb").length, 1);
  // and with a press of jump, facing it
  const w2 = rig();
  inWater(w2, 51.2);
  w2.player.state.yaw = -Math.PI / 2;
  w2.press();
  assert.equal(w2.named("swimClimb").length, 1, "a press facing the edge climbs");
  assert.ok(w2.run(2, {}, () => w2.player.grounded));
});

test("swim: no current pushes you back far out at sea; the mountains' shore shelves up under you and you walk out onto it", () => {
  const w = rig();
  inWater(w, 300); // 250 m past the islands' bounds (the old current turned you back from 150)
  const x0 = w.player.pos.x;
  w.run(15, { move: { x: 1, y: 0 } });
  assert.ok(w.player.pos.x - x0 > 40, `swam on out (${(w.player.pos.x - x0).toFixed(1)} m in 15 s)`);
  assert.equal(w.named("swimFar").length, 0);
  // a shore past x 400 (as ski/index.js gives the ring of mountains): the seabed shelves up, then you wade out
  const ground = (x) => WATER_Y - 3 + (x - 400) * 0.25;
  w.player.hooks.shore = (x) => (x > 400 ? ground(x) : null);
  assert.ok(w.run(30, { move: { x: 1, y: 0 } }, () => w.player.grounded), "out of the water onto the shore");
  assert.equal(w.swim.swimming, false);
  const x = w.player.pos.x;
  assert.ok(x > 405 && x < 416 && Math.abs(w.player.pos.y - ground(x)) < 0.6, `standing at wading depth (${x.toFixed(1)}, ${w.player.pos.y.toFixed(2)})`);
});

test("swim: a press at the surface hops out of the water; a double-tap launches rocket flight from it", () => {
  const w = rig();
  inWater(w);
  w.press();
  assert.equal(w.swim.swimming, false, "out of the water");
  assert.ok(w.player.vel.y > 6, "hopping up");
  assert.ok(w.run(3, {}, () => w.swim.swimming), "and back in with a splash");
  assert.equal(w.named("swimStart").length, 2);
  assert.ok(w.run(4, {}, () => w.swim.depth < SWIM.float + 0.3), "bobs back up to the surface");
  w.press();
  w.run(0.12);
  w.press();
  assert.equal(w.player.flying, true, "the second press flies");
  assert.equal(w.named("flyStart").length, 1);
  // flying down into the sea stops the flight and swims
  w.run(0.1, { descendHeld: true });
  assert.ok(w.run(6, {}, () => w.swim.swimming), "comes down into the water");
  assert.equal(w.player.flying, false);
});

test("swim: nitro under water is a torpedo dash (10 m/s) on nitro's own recharge", () => {
  const w = rig();
  inWater(w);
  w.run(1, { move: { x: 0, y: 1 } });
  w.reset();
  w.input.nitro = true;
  w.run(1);
  assert.equal(w.named("swimDash").length, 1);
  assert.ok(w.seen.maxH > SWIM.dash * 0.85 && w.seen.maxH < SWIM.dash * 1.05, `dashes at ${w.seen.maxH.toFixed(2)} m/s`);
  assert.ok(w.player.nitro.cool > 0, "nitro recharges after it");
  w.input.nitro = true;
  w.run(0.1);
  assert.equal(w.named("swimDash").length, 1, "not again until it's ready");
  assert.equal(w.named("nitroNotReady").length, 1);
});

test("waves: the CPU surface matches the shader's sum; the seabed stays over the kill plane; rock thins out with depth", () => {
  // the Gerstner point that lands on (x, z) is found: its displaced position is (x, z) again
  for (const [x, z, t] of [[3, 4, 0], [-70, 12, 9.5], [140, -88, 123.4]]) {
    const h = waveHeight(x, z, t);
    assert.ok(h > WATER_Y - 0.75 && h < WATER_Y + 0.75, `a calm swell (${h.toFixed(2)})`);
    assert.equal(waveHeight(x, z, t, WAVES.length, 0), WATER_Y, "no waves on the flat tier");
  }
  for (let i = 0; i < 200; i++) {
    const b = seabedAt(i * 37.1 - 3000, i * 53.3 - 4000);
    assert.ok(b > TUNE.killY + 1 && b < -18.5, `the sand at ${b.toFixed(2)}`);
  }
  assert.equal(rockLevel(1), null);
  assert.ok(rockLevel(-1) > rockLevel(-5) && rockLevel(-5) > rockLevel(-10) && rockLevel(-10) > rockLevel(-14));
  assert.equal(rockLevel(-18), null, "open water under the islands");
});

test("sea folk: four NPCs live in the water, each with a depth (Rekt on a reef), and their personas say so", () => {
  const sea = NPCS.filter((n) => n.home.sea);
  assert.deepEqual(sea.map((n) => n.id), ["fren", "wen", "anon", "rekt"]);
  for (const n of sea) {
    assert.ok(Number.isFinite(n.home.depth) && n.home.depth >= 0 && n.home.depth < 16, `${n.id}'s depth is in the water, over the sand`);
    assert.ok(n.barks.length >= 12 && n.offline.hello && n.offline.unknown && n.offline.outro && n.offline.decline);
    assert.ok(!NPCS.some((m) => m !== n && m.id === n.id), "one id each");
  }
  assert.equal(sea.find((n) => n.id === "rekt").home.reef, true);
  const places = { plaza: { name: "Frens Plaza", regionName: "Send Town" } };
  assert.match(personaText(sea[0], { places }), /You live in the sea all round the land, off Frens Plaza \(Send Town\), at the surface/);
  assert.match(personaText(sea[1], { places }), /about 13 m under the surface/);
  assert.doesNotMatch(personaText(NPCS[0], { places }), /live in the sea/, "the island folk keep their homes");
});
