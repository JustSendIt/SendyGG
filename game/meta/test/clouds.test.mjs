// The clouds (public/js/meta/cloudsky.js, clouds.js) and the bounce off them: the shared maths that puts every cloud in
// the same place for every player and the server, the 3D client's bounce (player.js run at 60 frames a second over a
// real cloud), and the server's rule (game/meta/clouds.mjs over world.mjs) that lets a bounce's fast climb through only
// right above a cloud.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { apexOf, bounceSpeed, cloudsOf, domeAt, puffsOf } from "../../public/js/meta/cloudsky.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { createPlayer, TUNE } from "../../public/js/meta/player.js";
import { createWorld } from "../world.mjs";
import { BOUNCE_RISE, SKEW_S, ZONE_ABOVE, createCloudBounce } from "../clouds.mjs";
import { createLaunchPads } from "../pads.mjs";
import { loadSky } from "../rings.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { orbitOf } from "../../public/js/meta/moonorbit.js";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json");
const SKY = loadSky(FILE);
const DOC = SKY.doc;
const T0 = Date.UTC(2026, 10, 3, 12) / 1000;
const DT = 1 / 60;
const STEP = 1000 / 15;

/** A cloud standing clear (fully there, not over a pad, its middle a good top) at UTC second t. */
function goodCloud(C, t, layer = "low") {
  C.place(t);
  return C.list.find((c) => c.layer === layer && c.k === 1 && C.padClear(c.x, c.z) === 1 && C.topAt(c, c.x, c.z) > c.y + c.h * 0.8);
}

test("clouds: every player's sky is the same, from the seed and the UTC clock alone; a layer drifts as one at its speed", () => {
  const a = cloudsOf(JSON.parse(readFileSync(FILE, "utf8"))), b = cloudsOf(JSON.parse(readFileSync(FILE, "utf8")));
  const n = DOC.clouds.layers.reduce((s, l) => s + l.n, 0);
  assert.equal(a.list.length, n);
  a.place(T0 + 123.4);
  b.place(T0 + 123.4);
  assert.deepEqual(a.list.map((c) => [c.id, c.x, c.y, c.z, c.rx, c.rz, c.h, c.k]), b.list.map((c) => [c.id, c.x, c.y, c.z, c.rx, c.rz, c.h, c.k]), "two builds agree");
  // ten seconds on, every cloud has moved by its layer's speed (or wrapped round the box)
  const before = a.list.map((c) => [c.x, c.z]);
  a.place(T0 + 133.4);
  const [x0, z0, x1, z1] = DOC.clouds.box;
  a.list.forEach((c, i) => {
    let dx = c.x - before[i][0], dz = c.z - before[i][1];
    if (Math.abs(dx) > (x1 - x0) / 2) dx -= Math.sign(dx) * (x1 - x0);
    if (Math.abs(dz) > (z1 - z0) / 2) dz -= Math.sign(dz) * (z1 - z0);
    assert.ok(Math.abs(Math.hypot(dx, dz) - c.speed * 10) < 1e-6, `${c.id} drifted ${Math.hypot(dx, dz)} m in 10 s`);
    assert.ok(c.x >= x0 && c.x <= x1 && c.z >= z0 && c.z <= z1, "inside the box");
  });
  // near the box's edge a cloud fades out (it wraps round where nobody sees it)
  assert.equal(a.presence(x0 + 1, 0), a.presence(0, z1 - 1));
  assert.ok(a.presence(x0 + 1, 0) < 0.01 && a.presence(0, 0) === 1);
});

test("clouds: three layers under the edge of space, out of the moon, apart within a layer; the launch pads' columns stay clear", () => {
  const C = cloudsOf(DOC);
  C.place(T0);
  const layers = Object.fromEntries(DOC.clouds.layers.map((l) => [l.id, l]));
  const moon = DOC.moon;
  for (const c of C.list) {
    const L = layers[c.layer];
    assert.ok(c.y >= L.y[0] && c.y <= L.y[1], `${c.id} at y ${c.y}`);
    assert.ok(c.y + c.hMax < DOC.space - 20, `${c.id}'s top (${(c.y + c.hMax).toFixed(0)}) is under space (${DOC.space}), so a bounce never changes the world's shard`);
    assert.ok(Math.hypot(c.x - moon.p[0], c.y - moon.p[1], c.z - moon.p[2]) > moon.r + 150, "far from the moon");
    assert.ok(!orbitOf(moon).near([c.x, c.y, c.z], 150), "wherever it is in its day (moonorbit.js)");
    assert.ok(c.y > 40, "over the landmarks and the pillars");
  }
  // a layer's clouds never overlap (they drift together, so once is always)
  const [x0, z0, x1, z1] = DOC.clouds.box, W = x1 - x0, H = z1 - z0;
  for (const L of DOC.clouds.layers) {
    const l = C.list.filter((c) => c.layer === L.id);
    for (let i = 0; i < l.length; i++)
      for (let j = i + 1; j < l.length; j++) {
        const dx = Math.abs(l[i].x - l[j].x), dz = Math.abs(l[i].z - l[j].z);
        const d = Math.hypot(Math.min(dx, W - dx), Math.min(dz, H - dz));
        assert.ok(d > Math.max(l[i].rx, l[i].rz) + Math.max(l[j].rx, l[j].rz), `${l[i].id} and ${l[j].id} apart`);
      }
  }
  // over an hour, nothing stands in a pad's column: no top to bounce on, no bounce zone for the server
  let over = 0;
  for (let s = 0; s < 3600; s += 5) {
    C.place(T0 + s);
    for (const pad of DOC.pads.list)
      for (const c of C.list) {
        if (Math.hypot(c.x - pad.p[0], c.z - pad.p[2]) > Math.max(c.rx, c.rz)) continue;
        over++;
        for (let a = 0; a < 8; a++) {
          const x = pad.p[0] + Math.cos(a) * (DOC.clouds.clear - 1) * (a % 2), z = pad.p[2] + Math.sin(a) * (DOC.clouds.clear - 1) * (a % 2);
          assert.equal(C.topAt(c, x, z), -Infinity, `no cloud top on ${pad.id}'s column`);
          assert.equal(C.zone([x, c.y + c.h * 0.5, z], 0), null);
        }
      }
  }
  assert.ok(over > 0, "clouds do drift over the pads (and part there)");
});

test("clouds: a cloud that's nowhere near a pad is drawn the same without asking for each of its puffs", () => {
  const C = cloudsOf(DOC);
  let free = 0, near = 0;
  for (let h = 0; h < 48; h++) {
    for (const c of C.place(T0 / 1000 + h * 1800)) {
      const puffs = c.puffs ??= puffsOf(c), out = Math.max(...puffs.map((p) => Math.hypot(p.x, p.z)));
      if (!C.padFree(c.x, c.z, out)) near++;
      else if (++free) for (const p of puffs) assert.equal(C.padClear(c.x + p.x, c.z + p.z), 1);
    }
  }
  assert.ok(free > 100 && near > 5, `${free} free, ${near} near a pad`);
});

test("bounce: higher after a longer fall, higher with jump held or a pound, never under the floor or over the cap", () => {
  const B = DOC.clouds.bounce;
  let last = 0;
  for (const h of [0, 1, 3, 6, 10, 20, 30]) {
    const v = bounceSpeed(B, h);
    assert.ok(v >= last, `${h} m → ${v.toFixed(1)} m/s`);
    last = v;
  }
  assert.equal(bounceSpeed(B, 0), B.min, "a cloud always throws you");
  assert.ok(apexOf(bounceSpeed(B, 10)) < 10, "left alone, a bounce comes back lower than the fall");
  assert.ok(bounceSpeed(B, 10, true) - bounceSpeed(B, 10) === B.pump && bounceSpeed(B, 10, false, true) - bounceSpeed(B, 10) === B.pound);
  assert.equal(bounceSpeed(B, 500, true, true), B.max);
  assert.ok(apexOf(B.max) < 40, `the biggest bounce climbs ${apexOf(B.max).toFixed(1)} m`);
  assert.ok(bounceSpeed(B, 500, true, true, 26, 4) <= Math.sqrt(2 * 26 * 4) + 1e-9, "room overhead caps it");
  assert.ok(B.max > 30, "a big bounce climbs faster than the world otherwise allows (the server's rule is needed)");
});

/** player.js over a real cloud at UTC second t (clouds held still), hooked up as clouds.js does it. */
function rig(t = T0) {
  const C = cloudsOf(DOC);
  const c = goodCloud(C, t);
  const layout = { islandAt: (x, z) => (Math.abs(x) < 50 && Math.abs(z) < 50 ? "town" : null), field: (r, x, z) => Math.max(Math.abs(x), Math.abs(z)) - 50, bounds: [-50, -50, 50, 50] };
  const colliders = createColliders(layout);
  const events = [];
  const bus = { emit: (name, e = {}) => events.push({ name, ...e, p: e.p ? [e.p.x, e.p.y, e.p.z] : null }) };
  const player = createPlayer({ colliders, layout, bus });
  const out = { c: null, top: 0 };
  player.hooks.cloud = (x, z, y0, y1) => {
    const h = C.hit(x, z, y0, y1, out);
    return h ? { id: h.c.id, top: h.top } : null;
  };
  player.hooks.cloudBelow = (x, z, y) => C.below(x, z, y);
  player.hooks.bounce = (fallH, held, pound, top) => bounceSpeed(C.bounce, fallH, held, pound, 26, DOC.space - 4 - top);
  const input = { move: { x: 0, y: 0 }, runNow: false, jump: false, jumpHeld: false, pound: false, descendHeld: false, nitro: false };
  const run = (secs, held = {}, until = null) => {
    Object.assign(input, held);
    for (let i = 0; i < Math.round(secs / DT); i++) {
      player.update(DT, input, 0);
      input.jump = input.pound = input.nitro = false;
      if (until?.(player)) return true;
    }
    return false;
  };
  /** Puts him in the air at (x, y, z), falling (a flight just ended). */
  const drop = (x, y, z) => {
    player.fly(true);
    player.place(x, y, z, 0, true);
    player.fly(false);
  };
  const bounces = () => events.filter((e) => e.name === "cloudBounce");
  const top = C.topAt(c, c.x, c.z);
  return { C, c, top, player, input, run, drop, events, bounces };
}

test("bouncing: a fall onto a cloud throws you back up, as high as the fall earned; left alone the bounces die down to hops", () => {
  const w = rig();
  assert.ok(w.c, "a cloud to bounce on");
  w.drop(w.c.x, w.top + 20, w.c.z);
  assert.ok(w.run(8, {}, () => w.bounces().length === 1), "lands on the cloud's top and bounces");
  const b = w.bounces()[0];
  assert.ok(Math.abs(b.top - w.top) < 0.6, `on the top (${b.top.toFixed(2)} vs ${w.top.toFixed(2)})`);
  assert.ok(b.fallH > 19.5 && b.fallH < 20.5, `fell ${b.fallH.toFixed(2)} m`);
  assert.ok(Math.abs(b.v - bounceSpeed(DOC.clouds.bounce, b.fallH)) < 1e-9);
  assert.equal(w.player.floating, false, "a bounce isn't a float");
  // up it goes: its peak is the bounce's own height (no short hop with jump let go)
  let peak = 0;
  w.run(4, {}, (p) => ((peak = Math.max(peak, p.pos.y)), p.vel.y < 0 && peak > w.top + 1));
  assert.ok(Math.abs(peak - w.top - apexOf(b.v)) < 0.6, `climbs ${(peak - w.top).toFixed(1)} m (${apexOf(b.v).toFixed(1)} expected)`);
  // and back down onto it at full speed (no float over a cloud under a bounce): each bounce lower than the last
  let lastV = b.v;
  for (let i = 0; i < 16 && lastV > DOC.clouds.bounce.min; i++) {
    assert.ok(w.run(6, {}, () => w.bounces().length === 2 + i), `bounce ${i + 2}`);
    const v = w.bounces().at(-1).v;
    assert.ok(v <= lastV * (DOC.clouds.bounce.keep + 0.02), `${v.toFixed(1)} m/s after ${lastV.toFixed(1)}`);
    lastV = v;
  }
  assert.equal(lastV, DOC.clouds.bounce.min, "down to little hops");
  assert.ok(w.bounces().length < 14, `settled in ${w.bounces().length} bounces`);
  assert.equal(w.events.filter((e) => e.name === "land").length, 0, "never a landing");
});

test("bouncing: jump held at the touchdown keeps the bounces high; a pound bounces higher; flying passes through; off the edge, a float", () => {
  const w = rig();
  w.drop(w.c.x, w.top + 12, w.c.z);
  w.run(8, { jumpHeld: true }, () => w.bounces().length >= 5);
  const held = w.bounces().slice(1).map((b) => b.v);
  assert.ok(held.every((v) => v > 22), `held: ${held.map((v) => v.toFixed(1)).join(", ")} m/s`);
  assert.ok(w.bounces().every((b) => b.held));
  // a ground-pound onto it
  w.input.jumpHeld = false;
  w.run(6, {}, (p) => p.vel.y < -2 && p.pos.y > w.top + 6);
  w.input.pound = true;
  const n = w.bounces().length;
  w.run(4, {}, () => w.bounces().length > n);
  const pb = w.bounces().at(-1);
  assert.equal(pb.pound, true);
  assert.ok(pb.v >= bounceSpeed(DOC.clouds.bounce, pb.fallH) + DOC.clouds.bounce.pound - 1e-9 || pb.v === DOC.clouds.bounce.max);
  // flying down through it: no bounce, out the bottom
  const f = rig();
  f.player.fly(true);
  f.player.place(f.c.x, f.top + 6, f.c.z, 0, true);
  assert.ok(f.run(10, { descendHeld: true }, (p) => p.pos.y < f.c.y - 3), "flies down through the cloud");
  assert.equal(f.bounces().length, 0);
  // from below (a jump or a climb up into it) it never stops you either
  f.run(10, { descendHeld: false, jumpHeld: true }, (p) => p.pos.y > f.top + 3);
  assert.equal(f.bounces().length, 0);
  // bouncing, then steering off its edge: the bounces stop and a long fall floats, as ever
  const e = rig();
  e.drop(e.c.x, e.top + 8, e.c.z);
  e.run(4, {}, () => e.bounces().length === 1);
  assert.ok(e.run(12, { move: { x: 1, y: 0 } }, (p) => p.pos.x > e.c.x + e.c.rx + 2 && p.pos.y < e.top - 4), "off the edge and below its top");
  assert.equal(e.player.floating, true, "floating down");
  e.run(1.5, { move: { x: 0, y: 0 } });
  assert.ok(-e.player.vel.y < TUNE.float + 1, `at the float's ${-e.player.vel.y} m/s (a little more up here, in the thinner air)`);
  assert.equal(e.player.state.bouncing, false);
});

/** A world with the cloud rule on a moveable clock; join(account, p) connects and says hello there. */
function world({ clouds = true } = {}) {
  const clock = clockAt(T0 * 1000);
  const s = store(clock);
  const bounce = clouds ? createCloudBounce({ sky: SKY, clock }) : null;
  const w = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, pads: createLaunchPads({ sky: SKY }), clouds: bounce });
  async function join(account, p) {
    const ws = fakeSocket();
    const pl = await w.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region: "town", p, ry: 0 });
    return { ws, pl, at: [...p] };
  }
  /** Moves `who` by (dx, dy, dz) per move, `n` moves, arriving in pairs 5 ms apart (the network bunching them up). */
  function bunched(who, d, n) {
    for (let i = 0; i < n; i++) {
      clock.advance(i % 2 ? 5 : 2 * STEP - 5);
      who.at = who.at.map((v, j) => Math.round((v + d[j]) * 100) / 100);
      who.ws.msg({ t: "mv", p: who.at, ry: 0, a: 3 });
    }
  }
  return { clock, w, bounce, join, bunched, done: () => (w.stop(), s.close()) };
}

test("server: a bounce's climb goes through right above a cloud, even when moves bunch up; the same climb anywhere else is clamped", async () => {
  const climb = [0, (44 * STEP) / 1000, 0]; // 44 m/s: the biggest bounce, one move's worth
  const on = world();
  const off = world({ clouds: false });
  try {
    const c = goodCloud(cloudsOf(DOC), T0);
    const top = c.y + domeAt(c, 0, 0);
    // falling onto the top, then thrown up: through, with the rule
    const a = await on.join(7, [c.x, top + 3, c.z]);
    on.clock.advance(STEP);
    a.at = [c.x, top + 0.4, c.z];
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: 4 });
    on.bunched(a, climb, 10);
    assert.equal(a.ws.of("err").length, 0, "the bounce climbs unclamped");
    assert.ok(a.pl.p[1] > top + 28, `up to ${(a.pl.p[1] - top).toFixed(1)} m over the top`);
    assert.ok(a.pl.cloudBounce?.cloud === c.id, "the server saw a bounce off that cloud");
    // without the rule the very same moves are clamped (the world's 30 m/s)
    const b = await off.join(8, [c.x, top + 3, c.z]);
    off.clock.advance(STEP);
    b.at = [c.x, top + 0.4, c.z];
    b.ws.msg({ t: "mv", p: b.at, ry: 0, a: 4 });
    off.bunched(b, climb, 10);
    assert.equal(b.ws.last("err")?.code, "clamped", "too fast without a cloud under you");
    // with the rule but nowhere near a cloud: clamped
    const C = cloudsOf(DOC);
    C.place(on.clock() / 1000);
    let spot = null;
    for (let x = -200; x < 200 && !spot; x += 7) if (!C.zone([x, 70, 30], 40)) spot = [x, 70, 30];
    const g = await on.join(9, spot);
    on.bunched(g, climb, 10);
    assert.equal(g.ws.last("err")?.code, "clamped", "no cloud, no bounce");
    assert.equal(g.pl.cloudBounce ?? null, null);
  } finally {
    on.done();
    off.done();
  }
});

test("server: a bounce climbs no higher than the biggest bounce goes; where the clouds are is the server's own clock's reckoning", async () => {
  const on = world();
  try {
    const c = goodCloud(cloudsOf(DOC), T0);
    const top = c.y + c.hMax;
    const a = await on.join(7, [c.x, top + 1, c.z]);
    on.bunched(a, [0, (60 * STEP) / 1000, 0], 24); // 60 m/s: well past any bounce's height (37 m)
    const first = a.ws.of("err").find((m) => m.code === "clamped");
    assert.ok(first, "clamped past the bounce's height");
    const at = first.p[1] - top;
    assert.ok(at > apexOf(DOC.clouds.bounce.max) - 4 && at < apexOf(DOC.clouds.bounce.max) + ZONE_ABOVE + 8, `first clamped ${at.toFixed(1)} m over the top`);
    // the same spot ten minutes later: that cloud has drifted on, so there's no bounce there now
    const C = cloudsOf(DOC);
    on.clock.advance(600_000);
    C.place(on.clock() / 1000);
    const pad = Math.max(...C.list.map((q) => q.speed)) * SKEW_S + 2;
    const spot = [c.x, c.y + c.h * 0.5, c.z];
    assert.equal(on.bounce.zoneAt(spot, on.clock()), C.zone(spot, pad, ZONE_ABOVE), "the rule's zone is the shared maths at the server's time");
    assert.equal(C.zone(spot, pad, ZONE_ABOVE), null, "nothing there now");
    const b = await on.join(8, spot);
    on.bunched(b, [0, (44 * STEP) / 1000, 0], 10);
    assert.equal(b.ws.last("err")?.code, "clamped", "the cloud moved on");
    assert.ok(BOUNCE_RISE > DOC.clouds.bounce.max);
  } finally {
    on.done();
  }
});
