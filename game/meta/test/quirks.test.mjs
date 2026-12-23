import { test } from "node:test";
import assert from "node:assert/strict";
import { BALL, QUIRK_KINDS, QUIRK_LIMITS, checkQuirk, createBallKeeper } from "../quirks.mjs";
import { createWorld } from "../world.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

function setup() {
  const clock = clockAt();
  const s = store(clock);
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5 });
  async function join(account, region = "town", p = [10, 0, 10]) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
    return { ws, pl };
  }
  return { clock, world, join, done: () => (world.stop(), s.close()) };
}

test("quirks: checkQuirk passes a well-formed press near the sender and rounds it", () => {
  const r = checkQuirk({ t: "quirk", q: "shroom.town.1", k: 1, at: [12.3456, 9.87654] }, [10, 0, 10]);
  assert.deepEqual(r.out, { t: "quirk", q: "shroom.town.1", k: 1, at: [12.35, 9.88] });
  const ball = checkQuirk({ q: "ball.valley.0", k: 0, at: [11, 11], p: [11, 1, 11], v: [3, 2, -4] }, [10, 0, 10]);
  assert.deepEqual(ball.out, { t: "quirk", q: "ball.valley.0", k: 0, at: [11, 11], p: [11, 1, 11], v: [3, 2, -4] });
  for (const kind of QUIRK_KINDS) assert.ok(checkQuirk({ q: `${kind}.forge.0`, k: 0, at: [10, 10] }, [10, 0, 10]).out, kind);
});

test("quirks: checkQuirk refuses bad ids, values, positions and speeds, and drops far presses", () => {
  const p = [0, 0, 0];
  const bad = (m) => checkQuirk(m, p).bad;
  assert.ok(bad({ k: 0, at: [0, 0] }), "no id");
  assert.ok(bad({ q: "rocket.town.0", k: 0, at: [0, 0] }), "not a quirk kind");
  assert.ok(bad({ q: "shroom.moon.0", k: 0, at: [0, 0] }), "not a region");
  assert.ok(bad({ q: "shroom.town.100", k: 0, at: [0, 0] }), "number too long");
  assert.ok(bad({ q: "Shroom.town.0", k: 0, at: [0, 0] }), "upper case");
  assert.ok(bad({ q: "x".repeat(60), k: 0, at: [0, 0] }), "too long");
  assert.ok(bad({ q: "shroom.town.0", k: -1, at: [0, 0] }), "k below 0");
  assert.ok(bad({ q: "shroom.town.0", k: QUIRK_LIMITS.kMax + 1, at: [0, 0] }), "k too big");
  assert.ok(bad({ q: "shroom.town.0", k: 1.5, at: [0, 0] }), "k not whole");
  assert.ok(bad({ q: "shroom.town.0", k: 0 }), "no at");
  assert.ok(bad({ q: "shroom.town.0", k: 0, at: [0, NaN] }), "at not finite");
  assert.ok(bad({ q: "ball.town.0", k: 0, at: [0, 0], p: [0, 0] }), "p needs three numbers");
  assert.ok(bad({ q: "ball.town.0", k: 0, at: [0, 0], v: [0, 0, Infinity] }), "v not finite");
  assert.ok(bad({ q: "ball.town.0", k: 0, at: [0, 0], v: [40, 40, 0] }), "v too fast");
  assert.equal(checkQuirk({ q: "gong.town.0", k: 0, at: [QUIRK_LIMITS.reach + 1, 0] }, p).drop, "too far");
  assert.equal(checkQuirk({ q: "ball.town.0", k: 0, at: [1, 1], p: [50, 1, 0] }, p).drop, "too far");
});

test("quirks: a Send ID's press reaches everyone else in its instance, rate-limited; guests' never do", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    const b = await w.join(8);
    const elsewhere = await w.join(9, "forge");
    const g = await w.join(0);
    b.ws.clear();
    a.ws.clear();
    a.ws.msg({ t: "quirk", q: "hodl.town.0", k: 2, at: [11, 12] });
    assert.deepEqual(b.ws.last("quirk"), { t: "quirk", q: "hodl.town.0", k: 2, at: [11, 12], id: a.pl.id });
    assert.equal(g.ws.last("quirk")?.id, a.pl.id, "guests in the instance see it too");
    assert.equal(a.ws.of("quirk").length, 0, "not echoed to the sender");
    assert.equal(elsewhere.ws.of("quirk").length, 0, "another region doesn't hear it");
    // a burst of four, then one more every half second
    for (let i = 0; i < 6; i++) a.ws.msg({ t: "quirk", q: "gong.town.0", k: 0, at: [10, 10] });
    assert.equal(b.ws.of("quirk").length, QUIRK_LIMITS.burst);
    w.clock.advance(QUIRK_LIMITS.everyMs);
    a.ws.msg({ t: "quirk", q: "gong.town.0", k: 0, at: [10, 10] });
    assert.equal(b.ws.of("quirk").length, QUIRK_LIMITS.burst + 1);
    // a guest's press goes nowhere; a malformed one is an error to the sender; a far one is dropped quietly
    b.ws.clear();
    g.ws.msg({ t: "quirk", q: "gong.town.0", k: 0, at: [10, 10] });
    assert.equal(b.ws.of("quirk").length, 0);
    w.clock.advance(5000);
    a.ws.msg({ t: "quirk", q: "nope.town.0", k: 0, at: [10, 10] });
    assert.equal(a.ws.last("err").code, "bad");
    a.ws.msg({ t: "quirk", q: "gong.town.0", k: 0, at: [200, 200] });
    assert.equal(b.ws.of("quirk").length, 0);
  } finally {
    w.done();
  }
});

test("quirks: a beach ball's kick and rest are frames to keep; an ask is an ask; its values are checked", () => {
  const p = [10, 0, 10];
  const kick = checkQuirk({ q: "ball.town.0", k: BALL.kick, at: [11, 11], p: [11, 1, 11], v: [3, 2, -4] }, p);
  assert.equal(kick.ball, "frame");
  // a ball rests a little way from its kicker: up to restReach, where a press would be dropped
  const rest = checkQuirk({ q: "ball.town.0", k: BALL.rest, at: [40, 10], p: [40, 1, 10], v: [0, 0, 0] }, p);
  assert.equal(rest.ball, "frame");
  assert.deepEqual(rest.out.p, [40, 1, 10]);
  assert.equal(checkQuirk({ q: "ball.town.0", k: BALL.rest, at: [70, 10], p: [70, 1, 10], v: [0, 0, 0] }, p).drop, "too far");
  assert.equal(checkQuirk({ q: "ball.town.0", k: BALL.kick, at: [40, 10], p: [40, 1, 10], v: [1, 0, 0] }, p).drop, "too far", "a kick is a press: the kicker is at the ball");
  const ask = checkQuirk({ q: "ball.town.0", k: BALL.ask, at: [10, 10] }, p);
  assert.equal(ask.ball, "ask");
  assert.deepEqual(ask.out, { t: "quirk", q: "ball.town.0", k: BALL.ask, at: [10, 10] });
  assert.ok(checkQuirk({ q: "ball.town.0", k: BALL.none, at: [10, 10] }, p).bad, "none is the server's word, not a client's");
  assert.ok(checkQuirk({ q: "ball.town.0", k: 9, at: [10, 10] }, p).bad);
  const held = checkQuirk({ q: "ball.town.0", k: BALL.hold, at: [10, 10], p: [10, 2.6, 10], v: [0, 0, 0] }, p);
  assert.equal(held.ball, "frame", "a ball in someone's hands is kept like a kick");
  assert.ok(checkQuirk({ q: "ball.town.0", k: BALL.hold, at: [10, 10] }, p).bad, "a held ball needs where");
  assert.ok(checkQuirk({ q: "ball.town.0", k: BALL.rest, at: [10, 10] }, p).bad, "a rest needs where");
  assert.equal(checkQuirk({ q: "ball.town.0", k: BALL.kick, at: [10, 10] }, p).ball, undefined, "a kick without p and v is only a press (an old client's)");
  assert.equal(checkQuirk({ q: "gong.town.0", k: 1, at: [10, 10], p: [10, 1, 10], v: [0, 0, 0] }, p).ball, undefined, "only balls are kept");
});

test("quirks: the ball keeper stamps frames in a rising order, keeps the last per instance and answers asks", () => {
  const clock = clockAt();
  const keep = createBallKeeper({ clock });
  const i1 = {}, i2 = {};
  const a = keep.take(i1, { t: "quirk", q: "ball.town.0", k: 0, at: [1, 1], p: [1, 1, 1], v: [2, 0, 0] });
  const b = keep.take(i1, { t: "quirk", q: "ball.town.0", k: 1, at: [5, 1], p: [5, 1, 1], v: [0, 0, 0] });
  assert.equal(a.st, clock());
  assert.equal(b.st, a.st + 1, "two in the same millisecond still have an order");
  assert.equal(keep.get(i1, "ball.town.0").k, 1, "the last word is kept");
  assert.equal(keep.get(i2, "ball.town.0"), null, "instances keep their own");
  clock.advance(9000);
  const ans = keep.answer(i1, "ball.town.0", [0, 0]);
  assert.deepEqual(ans, { ...b, now: clock() });
  assert.deepEqual(keep.answer(i2, "ball.town.0", [3, 4]), { t: "quirk", q: "ball.town.0", k: BALL.none, at: [3, 4], now: clock() });
  // a handful of balls an instance, at most
  for (let n = 0; n < QUIRK_LIMITS.balls + 5; n++) keep.take(i2, { t: "quirk", q: `ball.town.${n}`, k: 0, at: [0, 0], p: [0, 1, 0], v: [0, 0, 0] });
  assert.equal(keep.get(i2, `ball.town.${QUIRK_LIMITS.balls + 2}`), null);
  assert.ok(keep.get(i2, "ball.town.0"));
  // a rest names the kick it settles: one that comes after someone else's kick is dropped, not kept
  const i3 = {};
  const k1 = keep.take(i3, { t: "quirk", q: "ball.town.0", k: 0, at: [1, 1], p: [1, 1, 1], v: [2, 0, 0], id: 1 });
  const k2 = keep.take(i3, { t: "quirk", q: "ball.town.0", k: 0, at: [2, 1], p: [2, 1, 1], v: [0, 0, 3], id: 2 });
  assert.equal(keep.take(i3, { t: "quirk", q: "ball.town.0", k: 1, at: [9, 1], p: [9, 1, 1], v: [0, 0, 0], id: 1 }, k1.st), null);
  assert.equal(keep.get(i3, "ball.town.0").st, k2.st);
  assert.equal(keep.take(i3, { t: "quirk", q: "ball.town.0", k: 1, at: [4, 1], p: [4, 1, 1], v: [0, 0, 0], id: 2 }, k2.st).k, 1);
  assert.ok(checkQuirk({ q: "ball.town.0", k: 1, at: [0, 0], p: [0, 1, 0], v: [0, 0, 0], of: -3 }, [0, 0, 0]).bad);
  assert.equal(checkQuirk({ q: "ball.town.0", k: 1, at: [0, 0], p: [0, 1, 0], v: [0, 0, 0], of: 77 }, [0, 0, 0]).of, 77);
});

test("quirks: a ball's kick goes to everyone in the instance, the kicker too, stamped; a newcomer's ask gets the last word", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    const b = await w.join(8);
    const g = await w.join(0);
    const elsewhere = await w.join(9, "forge");
    for (const s of [a, b, g, elsewhere]) s.ws.clear();
    a.ws.msg({ t: "quirk", q: "ball.town.0", k: BALL.kick, at: [11, 11], p: [11, 1, 11], v: [6, 3, 0] });
    const seen = b.ws.last("quirk");
    assert.equal(seen.id, a.pl.id);
    assert.equal(seen.st, w.clock());
    assert.deepEqual(a.ws.last("quirk"), seen, "the kicker hears its own kick back, with the stamp");
    assert.deepEqual(g.ws.last("quirk"), seen, "guests see the ball too");
    assert.equal(elsewhere.ws.of("quirk").length, 0);
    // the kicker's screen says where it stopped: the last word now
    w.clock.advance(4000);
    a.ws.msg({ t: "quirk", q: "ball.town.0", k: BALL.rest, at: [30, 11], p: [30, 1, 11], v: [0, 0, 0] });
    const rest = b.ws.last("quirk");
    assert.equal(rest.k, BALL.rest);
    // a newcomer (a guest's fine) asks, and gets it with the server's time
    w.clock.advance(60_000);
    const c = await w.join(0);
    c.ws.clear();
    b.ws.clear();
    c.ws.msg({ t: "quirk", q: "ball.town.0", k: BALL.ask, at: [10, 10] });
    assert.deepEqual(c.ws.last("quirk"), { ...rest, now: w.clock() });
    assert.equal(b.ws.of("quirk").length, 0, "an ask is answered to the asker alone");
    // in another region's instance the same ball has no word yet: it's at home
    elsewhere.ws.msg({ t: "quirk", q: "ball.town.0", k: BALL.ask, at: [10, 10] });
    assert.equal(elsewhere.ws.last("quirk").k, BALL.none);
    // a guest can ask but never kick
    c.ws.msg({ t: "quirk", q: "ball.town.0", k: BALL.kick, at: [11, 11], p: [11, 1, 11], v: [6, 3, 0] });
    assert.equal(b.ws.of("quirk").length, 0);
  } finally {
    w.done();
  }
});
