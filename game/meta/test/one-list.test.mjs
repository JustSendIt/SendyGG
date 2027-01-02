// Everyone in Sendy Universe is on one list (the owner, 2027-01-02: players see each other across district borders):
// worlds.js shardOf, world.mjs. Two people three meters apart see and hear each other whichever district, beach, stadium
// or height each stands in; a border crossed changes where you are and nothing else; what belongs to a place (a heat, a
// race, an NPC's bark) stays there; a full copy opens another, and a small one comes back to it.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CIRCUIT_REGION, createCircuit } from "../circuit.mjs";
import { createFriends } from "../friends.mjs";
import { loadSky } from "../rings.mjs";
import { HEAT, SKI_REGION, createSki } from "../ski.mjs";
import { LIMITS, SKY_REGION, SPORTS_REGION, createWorld } from "../world.mjs";
import { CAR_ANIM } from "../../public/js/meta/circuit/cars.js";
import { TRACK as T } from "../../public/js/meta/circuit/track.js";
import { SKI_ANIM, mountainsOf } from "../../public/js/meta/ski/resort.js";
import { DISTRICTS, ISLANDS, SHARED_REGIONS, UNIVERSE_SHARD, shardOf } from "../../public/js/meta/worlds.js";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const UNIVERSE = [...DISTRICTS.map((d) => d.id), ...SHARED_REGIONS];

/** A world with its mountains and its race track; `join(account, region, p)` connects a page and says hello. */
function setup({ pairs = [], barks, limits = {} } = {}) {
  const clock = clockAt(), s = store(clock), follows = new Set(pairs);
  const chain = { has: () => true, view: async (fn, [a, b]) => (follows.has(`${a}>${b}`) ? 1_700_000_000n : 0n) };
  const circuit = createCircuit({ db: s.db, clock, random: () => 0.5 }), ski = createSki({ db: s.db, sky: SKY, clock });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, barks, clock, limits: { helloMs: 60_000, ...limits }, random: () => 0.5, circuit, ski, friends: createFriends({ chain, clock }) });
  async function join(account, region, p = [0, 0, 0]) {
    const ws = fakeSocket(), pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
    const me = { ws, pl, at: [...p] };
    /** To `q` with animation `a`, `ms` after the last move (walking: a fifteenth of a second). */
    me.mv = (q, a = 1, ms = 1000 / 15) => (clock.advance(ms), (me.at = q), ws.msg({ t: "mv", p: q, ry: 0, a }));
    /** The region messages a page sends, a while apart (the world takes one every two seconds). */
    me.go = (to, more = {}) => (clock.advance(2500), ws.msg({ t: "region", region: to, ...more }));
    me.mv(p, 0);
    return me;
  }
  return { clock, world, join, circuit, ski, s, settle: () => new Promise((r) => setTimeout(r, 5)), done: () => (world.stop(), s.close()) };
}
const clear = (...ps) => ps.forEach((p) => p.ws.clear());
const comings = (p) => ["welcome", "join", "leave"].flatMap((t) => p.ws.of(t).map(() => t));

test("one list: every part of Sendy Universe is on it, each of the Playground's islands on its own", () => {
  assert.deepEqual([...new Set(UNIVERSE.map(shardOf))], [UNIVERSE_SHARD]);
  assert.deepEqual(ISLANDS.map(shardOf), ISLANDS);
  assert.deepEqual(new Set(UNIVERSE), new Set([...DISTRICTS.map((d) => d.id), SKY_REGION, SKI_REGION, SPORTS_REGION, CIRCUIT_REGION]));
});

test("one list: two people with a border between them see each other's steps and read each other's chat", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "farms", [-172.8, 0, -1.4]), b = await w.join(8, "treasury", [-172.8, 0, 1.6]);
    assert.deepEqual(b.ws.last("welcome").players.map((p) => [p.account, p.region]), [[7, "farms"]]);
    assert.deepEqual([a.ws.last("join").account, a.ws.last("join").region], [8, "treasury"]);
    w.world.tick();
    clear(a, b);
    b.mv([-172.5, 0, 1.6]);
    w.world.tick();
    assert.deepEqual(a.ws.last("st").s.map((r) => r.slice(0, 4)), [[b.pl.id, -172.5, 0, 1.6]]);
    b.ws.msg({ t: "chat", text: "hi over there" });
    a.ws.msg({ t: "chat", text: "hi back" });
    a.ws.msg({ t: "emote", e: "wave" });
    assert.deepEqual([a.ws.of("chat")[0].text, b.ws.of("chat").at(-1).text, b.ws.last("emote").e], ["hi over there", "hi back", "wave"]);
  } finally {
    w.done();
  }
});

test("one list: a border crossed changes where you are and nothing else: nobody leaves, nobody joins, no new welcome", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "farms", [-172.8, 0, -1.4]), b = await w.join(8, "treasury", [-172.8, 0, 1.6]), g = await w.join(0, "palace");
    w.world.tick();
    clear(a, b, g);
    b.go("farms");
    b.mv([-172.8, 0, 0.9]);
    w.world.tick();
    assert.deepEqual([comings(a), comings(b), comings(g)], [[], [], []]);
    const told = { t: "where", id: b.pl.id, region: "farms" };
    assert.deepEqual([a.ws.of("where"), g.ws.of("where"), b.ws.of("where")], [[told], [told], []], "the others hear it, guests too; you said it yourself");
    assert.equal(a.ws.last("st").s[0].length, 7, "a step, drawn as one");
    assert.equal(w.world.presence(8).region, "farms");
    // on through every part of the world, out to the mountains and up into space: still there for a, all the way
    clear(a, b);
    for (const r of [...UNIVERSE, "farms"]) b.go(r);
    assert.deepEqual([comings(a), comings(b)], [[], []]);
    assert.deepEqual(a.ws.of("where").map((m) => m.region), [...UNIVERSE, "farms"].filter((r, i, all) => r !== (all[i - 1] ?? "farms")), "each crossing once, none for the part you're in");
    // a guest crosses unseen, and the page that closes is gone for everyone, wherever they are
    clear(a);
    g.go("farms");
    assert.equal(a.ws.of("where").length, 0);
    b.ws.close(1000, "bye");
    assert.deepEqual([a.ws.last("leave"), g.ws.last("leave")], [{ t: "leave", id: b.pl.id }, { t: "leave", id: b.pl.id }]);
    assert.equal(w.s.progress.position(8).region, "farms");
  } finally {
    w.done();
  }
});

test("one list: a warp's landing is told as one (the others see them there at once), a step over a border isn't", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "farms", [0, 0, 0]), b = await w.join(8, "farms", [3, 0, 0]);
    w.world.tick();
    const row = (who, p) => (w.world.tick(), who.ws.last("st").s.find((r) => r[0] === p.pl.id));
    b.mv([3.3, 0, 0]);
    assert.equal(row(a, b).length, 7);
    b.go("fair");
    b.mv([400, 0, 50]);
    assert.deepEqual([row(a, b)[1], row(a, b)[7]], [400, 1]);
    b.mv([400.3, 0, 50]);
    assert.equal(row(a, b).length, 7, "only the landing");
    b.go("fair"); // (a door in the same district)
    b.mv([380, 0, 50]);
    assert.equal(row(a, b)[7], 1);
  } finally {
    w.done();
  }
});

test("one list: a heat is told to those in the mountains, the race and its computer drivers to those on the track", async () => {
  const w = setup();
  try {
    const hut = M.course.hut, line = T.at(T.length - 20, {});
    const skier = await w.join(11, SKI_REGION, [hut.x, hut.y, hut.z]), walker = await w.join(12, "palace"), driver = await w.join(13, CIRCUIT_REGION, [line.x, line.y + 0.5, line.z]);
    skier.ws.msg({ t: "ski", k: "heat" });
    assert.equal(skier.ws.last("skiHeat").racers.length, 1);
    driver.mv(driver.at, CAR_ANIM.drive);
    driver.ws.msg({ t: "circuit", k: "car", car: { id: "nightfall", paint: 0 } });
    assert.equal(walker.ws.last("look").car.id, "nightfall", "their car is everyone's to see");
    driver.ws.msg({ t: "circuit", k: "race" });
    driver.ws.msg({ t: "circuit", k: "npcs", n: 2, level: "normal" });
    assert.equal(driver.ws.last("circuitNpc").npcs.length, 2);
    for (const who of [walker, skier]) assert.ok(!who.ws.sent.some((m) => m.t.startsWith("circuit")), "nothing of the track");
    for (const who of [walker, driver]) assert.ok(!who.ws.sent.some((m) => m.t.startsWith("ski")), "nothing of the mountains");
    // who comes there hears what's on, with no new welcome
    clear(walker);
    walker.go(CIRCUIT_REGION);
    assert.deepEqual(walker.ws.sent.map((m) => m.t), ["circuitRace", "circuitNpc"]);
    clear(walker);
    walker.go(SKI_REGION);
    assert.deepEqual(walker.ws.sent.map((m) => m.t), ["skiHeat"]);
    // and who leaves is out of it, still on everyone's list: the last racer gone, the heat closes and the track's computer drivers go
    clear(walker, skier, driver);
    skier.go("palace");
    assert.equal(w.ski._heats.size, 0);
    driver.go("fair");
    w.circuit.tick();
    assert.equal(w.circuit._races?.size ?? 0, 0);
    assert.deepEqual([comings(walker), comings(skier), comings(driver)], [[], [], []]);
    w.world.tick();
    skier.mv([0, 0, 0]);
    w.world.tick();
    assert.ok(driver.ws.last("st").s.some((r) => r[0] === skier.pl.id));
  } finally {
    w.done();
  }
});

test("one list: an NPC's bark is heard in its own district", async () => {
  const w = setup({ barks: (region) => [{ npc: `n-${region}`, text: `Hello from ${region}` }] });
  try {
    const a = await w.join(7, "farms"), b = await w.join(8, "fair");
    w.world.barkTick();
    assert.equal(a.ws.of("npc").length + b.ws.of("npc").length, 0, "not as you walk in");
    w.clock.advance(20_000);
    w.world.barkTick();
    assert.deepEqual([a.ws.of("npc").map((m) => m.npc), b.ws.of("npc").map((m) => m.npc)], [["n-farms"], ["n-fair"]]);
  } finally {
    w.done();
  }
});

test("one list: a full copy opens another; you keep yours wherever you go; a small one joins the first again when there's room", async () => {
  const w = setup({ limits: { instance: 3 } });
  try {
    const [a, b, c] = [await w.join(1, "palace"), await w.join(2, "farms"), await w.join(3, SKI_REGION, [0, 400, 1500])];
    const d = await w.join(4, "fair"), e = await w.join(5, "quarter"), g = await w.join(0, "fair");
    const n = (p) => p.pl.instance.n;
    assert.deepEqual([n(a), n(b), n(c), n(d), n(e), n(g)], [1, 1, 1, 2, 2, 1], "a guest is where the most people are");
    assert.deepEqual(w.world.stats().instances.fair, [1, 1], "a guest in the first, a player in the second");
    const sum = (o) => Object.values(o).flat().reduce((x, y) => x + y, 0);
    assert.equal(sum(w.world.stats().instances), 6, "everyone counted once");
    for (const r of ["palace", CIRCUIT_REGION, SKY_REGION, "fair"]) d.go(r);
    assert.equal(n(d), 2, "moving about changes nobody's copy");
    await w.world.slowTick();
    assert.deepEqual([n(d), n(e)], [2, 2], "no room for both");
    b.ws.close(1000, "bye");
    await w.world.slowTick();
    assert.deepEqual([n(d), n(e)], [2, 2], "nobody is split from who they're with");
    c.ws.close(1000, "bye");
    clear(a, d, e, g);
    await w.world.slowTick();
    assert.deepEqual([n(d), n(e)], [1, 1]);
    assert.deepEqual([comings(a), comings(g), comings(d), comings(e)], [["join", "join"], ["join", "join"], ["welcome"], ["welcome"]]);
    assert.deepEqual(d.ws.last("welcome").players.map((p) => p.account).sort(), [1, 5]);
    assert.equal(d.ws.last("welcome").region, "fair", "and still where they stood");
    assert.deepEqual(w.world.stats().instances.fair, [2], "one copy again");
  } finally {
    w.done();
  }
});

test("one list: room for every guest beside the players, and a friend in another copy is reached wherever they are", async () => {
  assert.ok(LIMITS.guestsPerInstance >= LIMITS.guestConnections, "no guest ends up in a world without the players");
  const w = setup({ pairs: ["4>1", "1>4"], limits: { instance: 3 } });
  try {
    const a = await w.join(1, "palace", [10, 0, 0]), b = await w.join(2, "farms");
    await w.join(3, "farms");
    const d = await w.join(4, "fair");
    assert.equal(d.pl.instance.n, 2);
    // full: you stay with your own, and the page that asked hears who's there
    clear(d);
    d.go("palace", { with: 1 });
    await w.settle();
    assert.deepEqual([d.pl.instance.n, d.pl.region, d.ws.of("welcome").length, d.ws.last("welcome").players.length], [2, "palace", 1, 0]);
    b.ws.close(1000, "bye");
    // room again, and the friend has walked on meanwhile: still one list, so you're beside them there
    a.go("heights");
    clear(a, d);
    d.go("palace", { with: 1 });
    await w.settle();
    assert.deepEqual([d.pl.instance.n, comings(a), comings(d)], [1, ["join"], ["welcome"]]);
    assert.deepEqual(d.ws.last("welcome").players.find((p) => p.account === 1).region, "heights");
  } finally {
    w.done();
  }
});

test("one list: the Playground's islands keep to themselves, each its own", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "town"), b = await w.join(8, "palace"), c = await w.join(9, "valley");
    assert.equal(new Set([a, b, c].map((p) => p.pl.instance)).size, 3);
    clear(a, b, c);
    a.go("valley");
    assert.deepEqual([comings(a), comings(b), comings(c)], [["welcome"], [], ["join"]]);
    // out past the islands the two worlds are one
    a.go(SKI_REGION);
    assert.deepEqual([comings(b), b.ws.last("join").region, comings(c).at(-1)], [["join"], SKI_REGION, "leave"]);
  } finally {
    w.done();
  }
});

test("one list: a heat and a race taken up after a restart go on among everyone, in the first copy", async () => {
  const w = setup();
  try {
    const hut = M.course.hut, a = await w.join(11, SKI_REGION, [hut.x, hut.y, hut.z]);
    a.mv(a.at, SKI_ANIM.ski);
    a.ws.msg({ t: "ski", k: "heat" });
    assert.equal(a.ws.last("skiHeat").state, "open");
    w.clock.advance(HEAT.openMs);
    w.ski.tick();
    w.world.stop(); // (the deploy: the heat is written down)
    const ski = createSki({ db: w.s.db, sky: SKY, clock: w.clock }), circuit = createCircuit({ db: w.s.db, clock: w.clock, random: () => 0.5 });
    const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: w.s.progress, clock: w.clock, limits: { helloMs: 60_000 }, random: () => 0.5, circuit, ski });
    world.wake();
    try {
      assert.equal(ski._heats.size, 1);
      const join = async (account, region, p) => {
        const ws = fakeSocket(), pl = await world.connect(ws, reqAs(account));
        ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
        return { ws, pl };
      };
      const b = await join(12, "farms", [0, 0, 0]), back = await join(11, SKI_REGION, [hut.x, hut.y, hut.z]);
      assert.equal(back.pl.instance, b.pl.instance);
      assert.ok(back.pl.instance.skiHeat && back.ws.of("skiHeat").length, "their heat is on");
      assert.equal(b.ws.of("skiHeat").length, 0);
      assert.equal(b.ws.last("join").account, 11);
    } finally {
      world.stop();
    }
  } finally {
    w.s.close();
  }
});
