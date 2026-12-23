// Friends in the world (game/meta/friends.mjs, world.mjs): only Send IDs that follow each other see each
// other's presence, wave across the world and join each other's instance; "offline" and "not a friend" read
// the same; a region message for the region you're in keeps your instance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFriends } from "../friends.mjs";
import { createWorld } from "../world.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

/** A chain stand-in with a follow graph ("a>b") and a call counter. */
function graphChain(pairs = []) {
  const follows = new Set(pairs);
  const chain = {
    calls: 0,
    down: false,
    follows,
    has: (fn) => fn === "rhSocialFollowSince",
    async view(fn, [a, b]) {
      chain.calls++;
      if (chain.down) throw new Error("the chain is away");
      return follows.has(`${a}>${b}`) ? 1_700_000_000n : 0n;
    },
  };
  return chain;
}

test("friends: a friend follows you back; answers are cached a minute and kept while the chain is away", async () => {
  const clock = clockAt();
  const chain = graphChain(["7>8", "8>7", "7>9"]);
  const f = createFriends({ chain, clock });
  assert.equal(await f.mutual(7, 8), true);
  assert.equal(await f.mutual(8, 7), true);
  assert.equal(await f.mutual(7, 9), false, "a one-way follow is not a friend");
  assert.equal(await f.mutual(7, 7), false);
  assert.equal(await f.mutual(0, 8), false);
  const n = chain.calls;
  await f.mutual(7, 8);
  assert.equal(chain.calls, n, "cached");
  chain.down = true;
  clock.advance(61_000);
  assert.equal(await f.mutual(7, 8), true, "the chain is away: the last answer");
  chain.down = false;
  chain.follows.delete("8>7");
  f.forget(7, 8);
  assert.equal(await f.mutual(7, 8), false, "an unfollow shows once the cache lets go");
  assert.equal(await createFriends({ chain: { has: () => false }, clock }).mutual(7, 8), false, "no follow graph in this world: nobody is a friend");
});

/** A world with friends over fakes; `join(account, region)` connects and says hello. */
function setup({ pairs = [], limits = {} } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const chain = graphChain(pairs);
  const friends = createFriends({ chain, clock });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, log: () => {}, limits: { helloMs: 60_000, ...limits }, random: () => 0.5, friends });
  async function join(account, region = "town", p = [0, 0, 0]) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
    return { ws, pl };
  }
  const settle = () => new Promise((r) => setTimeout(r, 5));
  return { clock, world, join, settle, chain, done: () => (world.stop(), s.close()) };
}

test("world: presence is a visible Send ID's region, instance and room; guests and the gone have none", async () => {
  const w = setup({ limits: { instance: 2 } });
  try {
    const a = await w.join(7, "valley");
    await w.join(8, "valley");
    const g = await w.join(0, "valley");
    assert.deepEqual(w.world.presence(7), { name: "@player7", region: "valley", instance: 1, room: false });
    assert.equal(w.world.presence(0), null, "a guest is nobody's presence");
    assert.equal(w.world.presence(99), null);
    a.ws.close(1000, "bye");
    assert.equal(w.world.presence(7), null);
    assert.equal(w.world.presence(8).room, true, "a place came free");
    g.ws.close(1000, "bye");
  } finally {
    w.done();
  }
});

test("world: a wave reaches a friend anywhere; a non-friend and someone offline get the same answer; one at a time", async () => {
  const w = setup({ pairs: ["7>8", "8>7", "7>9"] });
  try {
    const a = await w.join(7, "town");
    const b = await w.join(8, "forge");
    const c = await w.join(9, "forge");
    a.ws.msg({ t: "wave", to: 8 });
    await w.settle();
    assert.deepEqual(b.ws.last("wave"), { t: "wave", from: 7, name: "@player7", region: "town" });
    assert.deepEqual(a.ws.last("waved"), { t: "waved", to: 8, name: "@player8" });
    a.ws.msg({ t: "wave", to: 9 }); // 7 follows 9, 9 doesn't follow back
    await w.settle();
    const notFriend = a.ws.last("err");
    assert.equal(notFriend.code, "wave");
    assert.equal(c.ws.of("wave").length, 0, "a one-way follow can't reach them");
    w.clock.advance(5000);
    a.ws.msg({ t: "wave", to: 42 }); // nobody online
    await w.settle();
    assert.deepEqual(a.ws.last("err"), notFriend, "offline reads the same as not a friend");
    a.ws.msg({ t: "wave", to: 8 });
    await w.settle();
    assert.equal(a.ws.last("err").code, "slow", "the same friend once per 20 s");
    assert.equal(b.ws.of("wave").length, 1);
    w.clock.advance(20_001);
    a.ws.msg({ t: "wave", to: 8 });
    await w.settle();
    assert.equal(b.ws.of("wave").length, 2);
    const g = await w.join(0, "town");
    g.ws.msg({ t: "wave", to: 8 });
    await w.settle();
    assert.equal(b.ws.of("wave").length, 2, "guests don't wave");
    a.ws.msg({ t: "wave", to: 7 });
    assert.equal(a.ws.last("err").code, "bad", "not at yourself");
  } finally {
    w.done();
  }
});

test("world: joining a friend puts you in their instance when you're friends and it has room; a region you're in keeps your instance", async () => {
  const w = setup({ pairs: ["7>8", "8>7"], limits: { instance: 2 } });
  try {
    const a = await w.join(7, "town");
    const x = await w.join(30, "town"); // a's instance is full now
    const f = await w.join(8, "forge"); // a friend of 7, elsewhere
    const n = await w.join(40, "town"); // the next instance of town
    const mine = a.ws.last("welcome").instance;
    const other = n.ws.last("welcome").instance;
    assert.notEqual(other, mine);
    // full: the friend lands in town, in an instance with room
    w.clock.advance(3000);
    f.ws.msg({ t: "region", region: "town", with: 7 });
    await w.settle();
    assert.equal(f.ws.last("welcome").instance, other, "a's instance is full");
    // a place comes free: joining again finds a, and the move that came right behind the region message waits for it
    x.ws.close(1000, "bye");
    w.clock.advance(3000);
    f.ws.msg({ t: "region", region: "town", with: 7 });
    f.ws.msg({ t: "mv", p: [500, 0, 500], ry: 0, a: 0 });
    await w.settle();
    const hi = f.ws.last("welcome");
    assert.equal(hi.instance, mine);
    assert.ok(hi.players.some((p) => p.account === 7), "beside them");
    assert.equal(f.ws.of("err").filter((e) => e.code === "clamped").length, 0, "the held move was a warp's landing, not clamped");
    assert.deepEqual(f.pl.p, [500, 0, 500]);
    // not friends: no joining (40 asks for 7's instance and stays in its own)
    w.clock.advance(3000);
    n.ws.msg({ t: "region", region: "town", with: 7 });
    await w.settle();
    assert.equal(n.ws.last("welcome").instance, other);
    // a region message for the region you're in keeps your instance, even when an earlier one has room
    w.clock.advance(3000);
    a.ws.close(1000, "bye");
    n.ws.msg({ t: "region", region: "town" });
    assert.equal(n.ws.last("welcome").instance, other, "a warp within your region never drops you in another instance");
  } finally {
    w.done();
  }
});
