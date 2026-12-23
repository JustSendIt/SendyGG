// Send Golf, watching the party's swing (public/js/golf/watch.js and golf.mjs group()'s `aim`): the swing being lined
// up goes out only from the side whose swing it is, at most once a second, and is gone with the swing; a watcher's
// camera watches them, follows their ball, and only once it has stopped hands back to your ball.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGolf, GOLF } from "../golf.mjs";
import { WATCH, caption, createWatch, nth, sendGate, watchTarget } from "../../public/js/golf/watch.js";
import { clockAt, store } from "./helpers.mjs";

function golf() {
  const clock = clockAt(), s = store(clock);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return { clock, s, g: createGolf({ db: s.db, clock, random, caddies: [{ id: "sendy", name: "Sendy" }] }) };
}

test("golf watch: the swing being lined up goes out only from the side whose swing it is, at most once a second, and goes with the swing", () => {
  const { clock, s, g } = golf();
  try {
    const { code } = g.newGroup();
    const a = g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    const b = g.start({ account: 8, name: "@bo" }, { caddy: "sendy", group: code, join: true });
    g.room(a.id, a.token, true);
    g.room(b.id, b.token, true);
    const aimOf = (id, as = b) => g.group(code, as.id, as.token).members.find((m) => m.id === id).aim;
    // both on the tee: either may swing, so either's lining up shows
    g.group(code, a.id, a.token, { club: "D", aim: 0.3, shape: 0.25 });
    assert.deepEqual(aimOf(a.id), { club: "D", aim: 0.3, shape: 0.3, by: "@ada" });
    g.group(code, a.id, a.token, { club: "3W", aim: 0.5 }); // too soon: the last one stands
    assert.equal(aimOf(a.id).club, "D");
    clock.advance(GOLF.aimEveryMs);
    g.group(code, a.id, a.token, { club: "3W", aim: 0.5 });
    assert.deepEqual(aimOf(a.id), { club: "3W", aim: 0.5, shape: 0, by: "@ada" });
    // nonsense, a club not in the bag, a stranger's token: ignored
    clock.advance(GOLF.aimEveryMs);
    g.group(code, a.id, a.token, { club: "XX", aim: 1 });
    g.group(code, a.id, "nope", { club: "D", aim: 2 });
    g.group(code, null, null, { club: "D", aim: 2 });
    assert.equal(aimOf(a.id).aim, 0.5);
    // the swing: it's gone; now @bo (still on the tee) is away, and @ada's lining up isn't taken till it's hers again
    clock.advance(GOLF.shotGapMs + 10);
    const read = g.caddy(a.id, a.token);
    g.shot(a.id, a.token, { club: read.club, aim: read.aim, power: 0.9, acc: 0 });
    assert.equal(aimOf(a.id), null);
    clock.advance(GOLF.aimEveryMs);
    const v = g.group(code, a.id, a.token, { club: "7i", aim: 1 });
    assert.deepEqual(v.away, [b.id]);
    assert.ok(v.turn?.turn, "@ada waits: @bo is away");
    assert.equal(aimOf(a.id), null);
    g.group(code, b.id, b.token, { club: "D", aim: -0.2 });
    assert.equal(aimOf(b.id, a).by, "@bo", "@ada sees what @bo is lining up");
    // a page that stops saying so: gone after a while
    clock.advance(GOLF.aimFreshMs + 1);
    assert.equal(aimOf(b.id, a), null);
  } finally {
    s.close();
  }
});

test("golf watch: whom you watch, what the caption says, and the order: watch → their ball in the air → it stops → back to your ball", () => {
  const ball = (x, z, lie = "fairway") => ({ x, z, lie });
  const g = { away: [2], members: [{ id: 1, name: "@me", state: 0, hole: 3, strokes: 1, ball: ball(0, 0) }, { id: 2, name: "@ada", state: 0, hole: 3, strokes: 1, ball: ball(0, -150) }] };
  const t = watchTarget(g, 1, { hole: 3 });
  assert.deepEqual([t.id, t.team, t.name], [2, false, "@ada"]);
  assert.equal(watchTarget({ ...g, away: [1] }, 1, { hole: 3 }), null, "your swing: nobody to watch");
  assert.equal(watchTarget({ ...g, away: [1, 2] }, 1, { hole: 3 }), null, "level with you: you may swing");
  assert.equal(watchTarget(g, 1, { hole: 4 }), null, "they're on another hole");
  assert.equal(watchTarget(g, 1, { hole: 3, partnerSwings: true, partner: "@bo" }).team, true, "teamed: your partner's swing of your ball");
  assert.equal(caption(g.members[1], { x: 0, z: 0 }), "@ada · 2nd shot · 150 m to the pin");
  assert.equal(caption({ name: "@ada", strokes: 2, ball: ball(3, 4, "green") }, { x: 0, z: 0 }), "@ada · 3rd shot · 5 m putt");
  assert.equal(caption({ name: "@ada", strokes: 3, ball: ball(3, 4, "green") }, { x: 0, z: 0 }, "@ada", true), "@ada · 3rd shot");
  assert.deepEqual([1, 2, 3, 4, 10].map(nth), ["1st", "2nd", "3rd", "4th", "10th"]);

  const w = createWatch();
  const seen = [];
  const step = (o) => seen.push(w.step({ dt: 0.5, ...o }));
  step({ target: t }); // they line up
  step({ target: t });
  step({ target: null, flying: true }); // their swing: the server says it's yours now, but their ball is still in the air
  step({ target: null, flying: true });
  step({ target: null }); // it stopped: back to your ball
  for (let i = 0; i < Math.ceil(WATCH.handoffS / 0.5); i++) step({ target: null });
  assert.deepEqual(seen.slice(0, 5), ["watch", "watch", "flight", "flight", "handoff"]);
  assert.equal(seen.at(-1), "mine");
  // still away after their swing (farthest again): their ball first, then them again
  const v = createWatch();
  assert.equal(v.step({ target: t }), "watch");
  assert.equal(v.step({ target: { ...t, key: "2:2:3" }, flying: true }), "flight");
  assert.equal(v.step({ target: { ...t, key: "2:2:3" } }), "watch");
  // ⏭ / Esc: back to your ball, and that swing isn't watched again; the next one is
  v.skip();
  assert.equal(v.step({ target: { ...t, key: "2:2:3" } }), "handoff");
  assert.equal(v.step({ target: { ...t, key: "2:2:3" }, flying: true }), "handoff", "a skipped swing's ball isn't followed");
  assert.equal(v.step({ target: { ...t, key: "2:3:3" } }), "watch");
});

test("golf watch: your lined-up swing goes out when it changes, never more than once a second", () => {
  const gate = sendGate(WATCH.sendEveryMs), sw = (aim, club = "D") => ({ club, aim, shape: 0 });
  assert.equal(gate(0, sw(0.1)), true);
  assert.equal(gate(200, sw(0.4)), false, "too soon");
  assert.equal(gate(1200, sw(0.1)), false, "unchanged");
  assert.equal(gate(1300, sw(0.4)), true);
  assert.equal(gate(2400, sw(0.4, "7i")), true, "a new club");
  assert.equal(gate(5000, null), false);
});
