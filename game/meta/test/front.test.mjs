// The things to do at the buildings' doors (public/js/meta/fun/front-*.js): planned beside each building's door with
// the quirks (quirk-place.js), clear of the door's own prompt, the paths and the building; each kind builds, plays a
// press (its own and another screen's) and steps its frames in Node.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FRONT_DOOR, PLAN, SIZE, doorway, planQuirks } from "../../public/js/meta/fun/quirk-place.js";
import { FRONTAGE, FRONT_KINDS } from "../../public/js/meta/fun/front-words.js";
import { FRONT_BUILDERS } from "../../public/js/meta/fun/front-kinds.js";
import { QUIRK_KINDS, checkQuirk } from "../quirks.mjs";

const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
/** A round island (region "town") with two of Send Town's buildings facing a road. */
function island() {
  const R = 70;
  const field = (r, x, z) => (r === "town" ? Math.hypot(x, z) - R : 99);
  const places = [
    { id: "idoffice", region: "town", x: -22, z: -14, ry: 0, fit: 8 },
    { id: "plaza", region: "town", x: 22, z: -14, ry: 0, fit: 8 },
  ];
  return {
    regionIds: ["town"],
    islands: { town: { x0: -R, z0: -R, w: 2 * R, h: 2 * R, res: 1 } },
    field,
    islandAt: (x, z) => (field("town", x, z) < 0 ? "town" : null),
    roads: { town: [[-60, 6, 60, 6], [-22, -4, -22, 6], [22, -4, 22, 6]] },
    places: new Map(places.map((p) => [p.id, p])),
    launchpad: { x: 900, z: 900, r: 5, spawn: { ry: Math.PI } },
    arrivals: {},
    bridges: [],
  };
}

test("front: each building gets its door-side toys, off the door, the paths and the buildings, and apart", () => {
  const was = PLAN.town;
  PLAN.town = { shroom: 2, rock: 1 };
  try {
    const L = island();
    const plan = planQuirks(L, []);
    const front = plan.quirks.filter((q) => q.front);
    for (const id of ["idoffice", "plaza"]) {
      const want = FRONTAGE[id].map(([k]) => k);
      assert.deepEqual(front.filter((q) => q.place === id).map((q) => q.kind), want, id);
    }
    assert.deepEqual(plan.frontMissing, []);
    for (const q of front) {
      assert.match(q.id, /^[a-z]{3,8}\.town\.\d{1,2}$/);
      assert.ok(checkQuirk({ q: q.id, k: 0, at: [q.x, q.z] }, [q.x, 0, q.z]).out, `${q.id} passes the server's check`);
      for (const p of L.places.values()) {
        const d = doorway(p, 1.4);
        assert.ok(Math.hypot(d.x - q.x, d.z - q.z) >= FRONT_DOOR + SIZE[q.kind] - 1e-6, `${q.id} keeps off ${p.id}'s door`);
      }
      for (const [ax, az, bx, bz] of L.roads.town) assert.ok(segDist(q.x, q.z, ax, az, bx, bz) >= 1.5 + SIZE[q.kind] - 1e-6, `${q.id} is off the road`);
      for (const o of plan.quirks) if (o !== q) assert.ok(Math.hypot(o.x - q.x, o.z - q.z) >= 1.6 + SIZE[q.kind] - 1e-6, `${q.id} and ${o.id} apart`);
    }
  } finally {
    PLAN.town = was;
  }
});

test("front: every kind the buildings use is known to the server, the words and the builders", () => {
  for (const list of Object.values(FRONTAGE)) {
    assert.ok(list.length >= 2 && list.length <= 3);
    for (const [k] of list) {
      assert.ok(QUIRK_KINDS.includes(k), k);
      assert.ok(FRONT_KINDS[k] && FRONT_BUILDERS[k], k);
    }
  }
});

test("front: each kind builds, answers a press and another screen's, and steps its frames", () => {
  const sent = [];
  const ctx = {
    world: { snapTo() {} },
    collide() {},
    interact: (o) => (ctx.last = o),
    on: (name, fn) => (ctx.onEmote = fn),
    play() {},
    float() {},
    say() {},
    pop() {},
    toast() {},
    aside: (text, o) => (ctx.aside_ = [text, o]),
    shake() {},
    rings: { ring() {} },
    bits: { burst() {} },
    send: (q, k) => sent.push([q.id, k]),
    youNear: () => true,
    busy: () => false,
    store: () => (ctx.st ??= {}),
    saveStore() {},
    panel: () => ({ close() {} }),
    openPlace() {},
  };
  globalThis.requestAnimationFrame ??= () => 0;
  globalThis.cancelAnimationFrame ??= () => {};
  for (const [kind, build] of Object.entries(FRONT_BUILDERS)) {
    const words = Object.values(FRONTAGE).flat().find(([k]) => k === kind)?.[1] ?? {};
    const q = { id: `${kind}.town.0`, kind, region: "town", n: 0, x: 3, z: 4, ry: 0.5, place: "idoffice", placeName: "the Send ID Office", words, front: true };
    const inst = build(ctx, q);
    assert.ok(inst.root instanceof THREE.Object3D, kind);
    assert.ok(Array.isArray(inst.still) && inst.still.every((m) => m.isMesh), `${kind}'s still parts are meshes`);
    if (kind !== "arcade") ctx.last.onInteract(); // (the arcade opens a page panel)
    for (let i = 0; i < 90; i++) inst.update(1 / 30, i / 30, false);
    inst.remote({ k: 1 });
    for (let i = 0; i < 90; i++) inst.update(1 / 30, 3 + i / 30, true);
  }
  assert.ok(sent.length >= 5, "a press others should see goes out");
  assert.match(ctx.aside_[0], /^📌 Today at the Send ID Office: /);
});

/** A quirks core for one toy at (3, 4) facing +z (ry 0), you standing `at` in front of it: what it sent, said, showed. */
function core(at = [3, 5.4]) {
  const out = { sent: [], said: [], floats: [], toasts: [], asides: [], plays: [] };
  const st = {};
  const ctx = {
    out,
    world: { snapTo: (p) => (ctx.world.player.pos.x = p[0], ctx.world.player.pos.z = p[2]), player: { pos: new THREE.Vector3(at[0], 0, at[1]), state: { yaw: Math.PI } } },
    colliders: { ray: (o, d, max) => max },
    players: () => [],
    collide() {},
    interact: (o) => (ctx.prompt = o),
    on: (name, fn) => (ctx.onEmote = fn),
    play: (n) => out.plays.push(n),
    float: (x, y, z, text) => out.floats.push(text),
    say: (a, text) => out.said.push(text),
    pop() {},
    toast: (t) => out.toasts.push(t),
    aside: (text, o) => out.asides.push([text, o]),
    shake() {},
    rings: { ring() {} },
    bits: { burst() {} },
    send: (q, k, extra) => out.sent.push([k, extra]),
    youNear: (x, z, r) => Math.hypot(ctx.world.player.pos.x - x, ctx.world.player.pos.z - z) < r,
    busy: () => false,
    store: () => st,
    saveStore() {},
    panel: () => ({ close() {} }),
    openPlace() {},
    huntHint: () => ({ kind: "gong", hint: "BWONNNG: by the Cutting Lab.", d: 40 }),
    openHunt() {},
  };
  return ctx;
}
const toy = (kind, ctx, words = Object.values(FRONTAGE).flat().find(([k]) => k === kind)?.[1] ?? {}) =>
  FRONT_BUILDERS[kind](ctx, { id: `${kind}.town.0`, kind, region: "town", n: 0, x: 3, z: 4, ry: 0, place: "idoffice", placeName: "the Send ID Office", words, front: true });
const run = (inst, secs, t0 = 0) => {
  for (let i = 0; i < secs * 30; i++) inst.update(1 / 30, t0 + i / 30, false);
  return t0 + secs;
};
const press = (ctx) => ctx.prompt.onInteract();
const part = (inst, name) => {
  let hit = null;
  inst.root.traverse((o) => o.name === name && (hit ??= o));
  return hit;
};

test("front: the bell plays its four-note chime when rung in time, and the house answers; a pause starts it again", () => {
  const ctx = core(), b = toy("bell", ctx);
  let t = 0;
  for (let i = 0; i < 4; i++) (press(ctx), (t = run(b, 0.5, t)));
  assert.deepEqual(ctx.out.sent.map(([k]) => k), [0, 1, 2, 3], "the four notes in order");
  t = run(b, 1.5, t);
  assert.ok(ctx.out.said.length === 1, "someone answers the door");
  t = run(b, 2.5, t);
  press(ctx);
  press(ctx);
  t = run(b, 2.5, t);
  press(ctx);
  assert.deepEqual(ctx.out.sent.slice(4).map(([k]) => k), [0, 0], "too slow: back to the first note");
  assert.match(ctx.prompt.verb, /\(2\/4\)/, "the prompt says which note is next");
});

test("front: on the bench the sparrows come, and hop down to the crumbs when you feed them", () => {
  const ctx = core([3, 10]), b = toy("bench", ctx), birds = part(b, "benchBirds"), crumbs = part(b, "benchCrumbs");
  run(b, 3);
  assert.ok(birds.count > 0, "seen from a little way off, they sit on the backrest");
  ctx.world.player.pos.set(3, 0, 4.9);
  run(b, 3, 3);
  assert.equal(birds.count, 0, "walking right up: they fly off");
  press(ctx);
  assert.equal(ctx.prompt.verb, "Feed the birds", "sat down: E feeds them");
  run(b, 6, 6);
  assert.equal(birds.count, 3, "sitting still, they come back");
  press(ctx);
  assert.equal(crumbs.count, 10);
  assert.deepEqual(ctx.out.sent.at(-1)[0], 1, "others see the crumbs");
  run(b, 3, 12);
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  birds.getMatrixAt(0, m);
  assert.ok(p.setFromMatrixPosition(m).y < 0.1, "down on the ground at the crumbs");
});

test("front: the kiosk's first capsule of the day is golden; a stuck one comes free with a bump", () => {
  const ctx = core([3, 5.4]), k = toy("kiosk", ctx);
  press(ctx);
  assert.ok(ctx.out.sent[0][0] & 512, "golden, and others see it golden");
  run(k, 4);
  assert.match(ctx.out.toasts[0], /golden/);
  press(ctx);
  assert.ok(!(ctx.out.sent[1][0] & 512), "only the first");
  run(k, 4, 4);
  // another screen's stuck capsule, freed by its owner's bump
  k.remote({ k: 256 + 1 });
  run(k, 1.2, 8);
  assert.equal(part(k, "item").visible, true, "stuck in the window");
  k.remote({ k: 1000 });
  run(k, 3, 10);
  assert.equal(part(k, "item").visible, false, "out, opened, gone");
});

test("front: the noticeboard's note flies to you with today's task, and a riddle for a quirk you haven't found", async () => {
  const ctx = core(), b = toy("board", ctx);
  press(ctx);
  assert.equal(part(b, "quirk-boardFlyer").visible, true);
  assert.ok(ctx.out.asides[0][1].actions.some(([label]) => /Quirk Hunt/.test(label)), "a way to the Quirk Hunt card");
  await new Promise((r) => setTimeout(r, 800));
  assert.match(ctx.out.said.at(-1), /^🔎 Lost & found: BWONNNG/);
  run(b, 1.2);
  assert.equal(part(b, "quirk-boardFlyer").visible, false);
});

test("front: tips build the busker's hype (more props, a finale) and fill their hat", async () => {
  const ctx = core(), b = toy("busker", ctx, { act: "hearts", name: "Plaza Pete" });
  const props = part(b, "balls"), coins = part(b, "buskerCoins");
  run(b, 0.5);
  assert.equal(props.count, 3);
  let t = 0.5;
  for (let i = 0; i < 5; i++) (press(ctx), (t = run(b, 2.2, t)));
  assert.equal(coins.count, 5, "a coin in the hat for each tip");
  assert.ok(props.count >= 5, "more props as the hype builds");
  await new Promise((r) => setTimeout(r, 1000));
  assert.ok(ctx.out.sent.some(([k]) => k === 2), "the finale, for everyone near");
});

test("front: pat the pup, throw its ball, and it fetches it back to you and goes home", () => {
  const ctx = core([3, 5.6]), p = toy("pup", ctx);
  press(ctx);
  assert.match(ctx.prompt.hold, /throw/, "holding E throws its ball");
  ctx.world.player.state.yaw = 0; // facing away from the pup's building, out over the plaza
  ctx.prompt.onHold();
  const [k, extra] = ctx.out.sent.at(-1);
  assert.equal(k, 1);
  assert.ok(extra.at[1] > 7, "thrown the way you face");
  const pupG = part(p, "pup");
  let far = 0;
  for (let i = 0; i < 4 * 30; i++) (p.update(1 / 30, i / 30, false), (far = Math.max(far, Math.hypot(pupG.position.x, pupG.position.z))));
  assert.ok(far > 4, `it ran after the ball (${far.toFixed(1)} m)`);
  assert.ok(Math.hypot(pupG.position.x, pupG.position.z - 1.6) < 1.5, "and brought it back to you");
  run(p, 12, 4);
  assert.equal(Math.hypot(pupG.position.x, pupG.position.z), 0, "home again");
  // three pats in a row: a roll over
  for (let i = 0; i < 3; i++) (press(ctx), run(p, 1.3, 20 + i));
  assert.ok(ctx.out.floats.includes("Good pup!"));
});

test("front: the striker's swing is timed on its climbing lights, and your best is marked", () => {
  const ctx = core([3, 5.6]), s = toy("striker", ctx), lights = part(s, "strikerLights");
  press(ctx);
  assert.equal(ctx.prompt.verb, "Swing now!");
  run(s, 0.95);
  assert.ok(lights.count >= 5, "the lights climb");
  press(ctx);
  const power = ctx.out.sent.at(-1)[0];
  assert.ok(power >= 80, `struck near the top (${power})`);
  run(s, 2.5, 1);
  assert.equal(ctx.store().front["striker:striker.town.0"].best, power, "your best kept");
  assert.equal(part(s, "quirk-strikerBest").visible, true, "and marked on the scale");
  // too slow: it swings itself, weakly
  run(s, 1, 4);
  press(ctx);
  run(s, 5, 5);
  assert.ok(ctx.out.floats.includes("Too slow!"));
});
