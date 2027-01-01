// The sky race and the stars of space (game/meta/rings.mjs) over the world socket (world.mjs): the server
// spawns the ring, the first Send ID whose kept move passes through it wins, a near miss or a guest never
// does, a teleport can't, the board counts all-time and today; sky.json agrees with the 3D client's flight.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorld, SKY_REGION } from "../world.mjs";
import { createRingRace, loadSky, passes, skyRoute, LEAP_NEAR, STAR_NEAR } from "../rings.mjs";
import { createLaunchPads, LAUNCH_RISE } from "../pads.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { TUNE } from "../../public/js/meta/player.js";
import { RING } from "../../public/js/meta/terrain.js";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const STEP = 1000 / 15; // ms between moves (15 a second)

/** A world with the race over fakes; `join(account, p)` connects and says hello at p. */
function setup({ leapNear = 20, random } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const race = createRingRace({ db: s.db, sky: SKY, clock, leapNear, ...(random ? { random } : {}) });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, race, pads: createLaunchPads({ sky: SKY }) });
  async function join(account, p = [0, 40, 0], region = "town") {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
    return { ws, pl, at: [...p] };
  }
  /** Flies `who` to `to` in legal moves (≤ 20 m/s), one every 1/15 s. */
  function fly(who, to, speed = 20) {
    const step = (speed * STEP) / 1000;
    for (let i = 0; i < 2000; i++) {
      const d = Math.hypot(to[0] - who.at[0], to[1] - who.at[1], to[2] - who.at[2]);
      if (d < 1e-6) break;
      const k = Math.min(1, step / d);
      who.at = who.at.map((v, j) => Math.round((v + (to[j] - v) * k) * 100) / 100);
      clock.advance(STEP);
      who.ws.msg({ t: "mv", p: who.at, ry: 0, a: 6 });
    }
  }
  return { clock, race, world, join, fly, s, done: () => (world.stop(), s.close()) };
}

test("rings: passes() is a crossing of the ring's disc, not a brush past it", () => {
  const ring = { p: [0, 10.9, 0], n: [0, 0, 1], r: 6 };
  // the feet at y 10 put the body's centre (feet + 0.9) at the ring's centre
  assert.equal(passes(ring, [0, 10, -2], [0, 10, 2]), true, "straight through the middle");
  assert.equal(passes(ring, [0, 10, 2], [0, 10, -2]), true, "either way");
  assert.equal(passes(ring, [5.9, 10, -1], [5.9, 10, 1]), true, "near the rim (inside r + 0.5)");
  assert.equal(passes(ring, [7, 10, -1], [7, 10, 1]), false, "outside the rim");
  assert.equal(passes(ring, [0, 18, -1], [0, 18, 1]), false, "over the top");
  assert.equal(passes(ring, [0, 10, -3], [0, 10, -1]), false, "up to it but not through");
  assert.equal(passes(ring, [-3, 10, 0], [3, 10, 0]), false, "along its plane");
  assert.equal(passes(ring, [0, 10, -1], [0, 10, 0]), true, "into its plane from one side counts");
  // a long kept move still passes (the segment crosses the disc)
  assert.equal(passes(ring, [0, 10, -40], [1, 10, 40]), true);
});

test("rings: the server spawns a ring in the sky on start; hello brings it to everyone, guests too", async () => {
  const w = setup();
  try {
    const r0 = w.race.ring;
    assert.ok(r0 && r0.id && r0.r === SKY.doc.rings.r, "a ring is up as the world starts");
    assert.ok(SKY.inAir(r0.p, r0.r, w.clock()), `in the airspace, under the ceiling and out of the moon: ${r0.p}`); // (the moon where it was as the ring was drawn: it moves)
    assert.ok(Math.abs(Math.hypot(...r0.n) - 1) < 0.01, "a unit normal");
    const a = await w.join(7);
    const g = await w.join(0);
    assert.equal(a.ws.last("ring").ring.id, r0.id);
    assert.equal(g.ws.last("ring").ring.id, r0.id, "a guest sees the ring");
    assert.equal(a.ws.last("ring").why, "hello");
  } finally {
    w.done();
  }
});

test("rings: the first Send ID through wins, gets ringWon and the XP; everyone gets the next ring at once, somewhere else", async () => {
  const w = setup();
  try {
    const ring = w.race._place([0, 60.9, 0], [0, 0, 1]);
    const a = await w.join(7, [0, 60, -80]);
    const b = await w.join(8, [2, 60, -90]);
    const g = await w.join(0, [0, 60, -5]);
    w.fly(a, [0, 60, -10]);
    w.fly(b, [2, 60, -20]);
    assert.equal(w.race.ring.id, ring.id, "nobody through yet");
    // the guest is right there and flies through first: its moves are ignored, it never wins
    g.ws.msg({ t: "mv", p: [0, 60, 5], ry: 0, a: 6 });
    assert.equal(w.race.ring.id, ring.id, "a guest can't take a ring");
    w.fly(a, [0, 60, 10]);
    const won = a.ws.last("ringWon");
    assert.ok(won, "the winner hears it");
    assert.equal(won.id, ring.id);
    assert.equal(won.xp, SKY.doc.rings.xp);
    assert.equal(won.all, 1);
    assert.equal(won.today, 1);
    assert.equal(won.rankAll, 1);
    const next = w.race.ring;
    assert.notEqual(next.id, ring.id, "a new ring at once");
    assert.ok(Math.hypot(next.p[0] - ring.p[0], next.p[1] - ring.p[1], next.p[2] - ring.p[2]) >= SKY.doc.rings.gap, "somewhere else");
    for (const s of [a, b, g]) {
      const m = s.ws.last("ring");
      assert.equal(m.ring.id, next.id, "everyone hears the next ring");
      assert.equal(m.why, "won");
      assert.deepEqual({ id: m.prev.id, account: m.prev.account }, { id: ring.id, account: 7 }, "and who took the last one");
    }
    // the second one through the old ring's place gets nothing
    w.fly(b, [2, 60, 10]);
    assert.equal(b.ws.of("ringWon").length, 0, "second place wins nothing");
    assert.equal(w.race.countsOf(8).all, 0);
    assert.equal(w.race.countsOf(7).all, 1);
  } finally {
    w.done();
  }
});

test("rings: a near miss, over the top or alongside never counts; a clamped move counts only as far as the clamp kept it", async () => {
  const w = setup();
  try {
    const ring = w.race._place([0, 60.9, 0], [0, 0, 1]);
    const a = await w.join(7, [0, 60, -60]);
    w.fly(a, [8, 60, -5]);
    w.fly(a, [8, 60, 5]); // beside the rim
    w.fly(a, [0, 70, 5]);
    w.fly(a, [0, 70, -5]); // over the top
    w.fly(a, [-20, 60, -0.5]);
    w.fly(a, [20, 60, -0.5]); // alongside, never crossing
    assert.equal(w.race.ring.id, ring.id);
    assert.equal(a.ws.of("ringWon").length, 0);
    // a cheat: one move from 30 m in front to 30 m behind in 1/15 s. The server clamps it to 2.5 m + speed: short of the ring
    w.fly(a, [0, 60, -30]);
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: [0, 60, 30], ry: 0, a: 6 });
    assert.equal(a.ws.last("err")?.code, "clamped");
    assert.equal(w.race.ring.id, ring.id, "the teleport through it was clamped short");
    assert.equal(a.ws.of("ringWon").length, 0);
  } finally {
    w.done();
  }
});

test("rings: a warp or a hello landing in the air near a ring that's up sits it out (no teleporting to a win); landing on the ground doesn't", async () => {
  const w = setup({ leapNear: LEAP_NEAR });
  try {
    const ring = w.race._place([0, 60.9, 0], [0, 0, 1]);
    // a reconnect (hello) right beside the ring: its passes don't count for this ring
    const a = await w.join(7, [0, 60, -8]);
    w.fly(a, [0, 60, 8]);
    assert.equal(w.race.ring.id, ring.id, "a hello beside it can't take it");
    // a warp (region, then a move anywhere) to beside it: the same
    const b = await w.join(8, [0, 60, -400]);
    b.ws.msg({ t: "region", region: "town" });
    w.clock.advance(STEP);
    b.at = [0, 60, -10];
    b.ws.msg({ t: "mv", p: b.at, ry: 0, a: 6 });
    w.fly(b, [0, 60, 10]);
    assert.equal(w.race.ring.id, ring.id, "a warp beside it can't take it");
    // a warp to the ground under it (a door, a warp ring) and a climb is the race itself: it wins
    const d = await w.join(10, [0, 0.5, -900]);
    d.ws.msg({ t: "region", region: "town" });
    w.clock.advance(STEP);
    d.at = [0, 0.5, -12];
    d.ws.msg({ t: "mv", p: d.at, ry: 0, a: 0 });
    w.fly(d, [0, 60, -12], 25);
    w.fly(d, [0, 60, 10], 25);
    assert.equal(d.ws.last("ringWon")?.id, ring.id, "landing on the ground isn't a leap: the climb from there wins");
    // flying in from afar (the hello was before the ring and far away) wins
    const c = await w.join(9, [0, 60, -600]);
    w.clock.advance(1000);
    const r2 = w.race._place([0, 60.9, -300], [0, 0, 1]);
    w.fly(c, [0, 60, -280], 30);
    assert.equal(c.ws.last("ringWon")?.id, r2.id, "a flyer from afar wins it");
  } finally {
    w.done();
  }
});

test("rings: a district's border crossed on the way, however near the ring, is flying in: the pass wins", async () => {
  const w = setup({ leapNear: LEAP_NEAR });
  try {
    const a = await w.join(7, [0, 60, -600]);
    w.clock.advance(1000);
    const ring = w.race._place([0, 60.9, -300], [0, 0, 1]);
    for (const [z, region] of [[-540, "valley"], [-420, "town"], [-330, "valley"], [-302, "town"]]) {
      w.fly(a, [0, 60, z], 30);
      a.ws.msg({ t: "region", region });
    }
    w.fly(a, [0, 60, -280], 30);
    assert.equal(a.ws.of("err").length, 0);
    assert.equal(a.ws.last("ringWon")?.id, ring.id);
  } finally {
    w.done();
  }
});

test("rings: space is one more shard of the world: flown into (no warp), flyers there see each other", async () => {
  const w = setup();
  try {
    const a = await w.join(7, [0, 240, 0]);
    const b = await w.join(8, [300, 240, 300], "valley");
    w.clock.advance(STEP);
    a.ws.msg({ t: "region", region: SKY_REGION });
    b.ws.msg({ t: "region", region: SKY_REGION });
    assert.equal(a.ws.last("welcome").region, SKY_REGION);
    assert.ok(b.ws.last("welcome").players.some((p) => p.account === 7), "the other flyer is there");
    // up there moves are still checked for speed (space is flown into, never warped to)
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: [0, 900, 0], ry: 0, a: 6 });
    assert.equal(a.ws.last("err")?.code, "clamped", "no jump to the moon");
    // the ceiling is accepted up to sky.json's, past the old 1000 m
    assert.ok(w.world.stats().instances[SKY_REGION].length >= 1);
    const c = await w.join(9, [0, SKY.doc.ceiling, 0], SKY_REGION);
    assert.equal(c.ws.last("welcome").region, SKY_REGION, "hello at the ceiling is fine");
  } finally {
    w.done();
  }
});

test("rings: a ring nobody takes moves on after its time; the board counts all-time and today (UTC), ties to whoever got there first", async () => {
  const w = setup();
  try {
    const r0 = w.race.ring;
    w.clock.advance(SKY.doc.rings.ttl * 1000 - 1);
    w.race.tick();
    assert.equal(w.race.ring.id, r0.id);
    const a = await w.join(7, [0, 60, -60]);
    a.ws.clear();
    w.clock.advance(1);
    w.race.tick();
    assert.notEqual(w.race.ring.id, r0.id, "it moved on");
    assert.equal(a.ws.last("ring").why, "moved");
    assert.equal(a.ws.last("ring").prev.expired, true);
    // wins: #7 two yesterday and one today, #8 two today, #9 one today
    const b = await w.join(8, [0, 60, -60]);
    const c = await w.join(9, [0, 60, -60]);
    const through = (who) => {
      w.race._place([who.at[0], 60.9, who.at[2] + 20], [0, 0, 1]);
      w.fly(who, [who.at[0], 60, who.at[2] + 40]);
      w.fly(who, [who.at[0], 60, -60]);
    };
    through(a);
    through(a);
    w.clock.advance(86_400_000);
    through(b);
    through(a);
    through(c);
    through(b);
    const board = w.race.board();
    assert.deepEqual(board.all.map((r) => [r.account, r.n]), [[7, 3], [8, 2], [9, 1]]);
    assert.deepEqual(board.today.map((r) => [r.account, r.n]), [[8, 2], [7, 1], [9, 1]], "today: #7 got its one before #9");
    assert.equal(board.total, 6);
    assert.deepEqual(w.race.countsOf(7), { all: 3, today: 1, rankAll: 1, rankToday: 2 });
    assert.deepEqual(w.race.countsOf(9), { all: 1, today: 1, rankAll: 3, rankToday: 3 });
    assert.deepEqual(w.race.countsOf(10), { all: 0, today: 0, rankAll: null, rankToday: null });
  } finally {
    w.done();
  }
});

test("rings: GET /rings is the board with names; POST /skystar takes a star of space only near where the world saw you, once", async () => {
  const w = setup();
  const limit = rateLimiter(w.clock);
  const m = { race: w.race, sky: SKY, facts: fakeFacts(), world: w.world, progress: w.s.progress, limit };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const account = Number(req.headers["x-account"] ?? 0);
    try {
      if ((await skyRoute(m, req, res, url, { account })) === false) res.writeHead(404).end();
    } catch (e) {
      res.writeHead(e.status ?? 500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message, ...(e.extra ?? {}) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, account = 0, body) => {
    const res = await fetch(base + p, { method, headers: { "x-account": String(account), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try {
    const a = await w.join(7, [0, 60, -60]);
    w.race._place([0, 60.9, -40], [0, 0, 1]);
    w.fly(a, [0, 60, -20]);
    const board = await call("GET", "/api/rh/meta/rings", 7);
    assert.equal(board.status, 200);
    assert.deepEqual(board.body.all, [{ account: 7, name: "@player7", n: 1 }]);
    assert.deepEqual(board.body.today, [{ account: 7, name: "@player7", n: 1 }]);
    assert.equal(board.body.me.all, 1);
    assert.ok(board.body.ring?.id, "and the ring now");
    const guestBoard = await call("GET", "/api/rh/meta/rings", 0);
    assert.equal(guestBoard.status, 200);
    assert.equal(guestBoard.body.me, undefined, "a guest sees the board, no 'me'");
    // a star of space: far from it, refused; flown to, taken; again, already
    const star = SKY.doc.stars.list[0];
    const far = await call("POST", "/api/rh/meta/skystar", 7, { starId: star.id });
    assert.equal(far.status, 409);
    assert.equal(far.body.notHere, true);
    const b = await w.join(8, [star.p[0], star.p[1] - 60, star.p[2]], SKY_REGION);
    w.clock.advance(10_000);
    w.fly(b, [star.p[0], star.p[1] - STAR_NEAR + 4, star.p[2]], 25);
    const got = await call("POST", "/api/rh/meta/skystar", 8, { starId: star.id });
    assert.equal(got.status, 200, JSON.stringify(got.body));
    assert.deepEqual([got.body.saved, got.body.xp, got.body.total], [true, SKY.doc.stars.xp, 1]);
    assert.deepEqual(w.s.progress.stars(8), [`sky:${star.id}`]);
    const again = await call("POST", "/api/rh/meta/skystar", 8, { starId: star.id });
    assert.equal(again.status, 409);
    assert.equal(again.body.already, true);
    const guest = await call("POST", "/api/rh/meta/skystar", 0, { starId: star.id });
    assert.deepEqual([guest.status, guest.body.saved], [200, false], "a guest's star stays in its browser");
    assert.equal((await call("POST", "/api/rh/meta/skystar", 8, { starId: "nope" })).status, 404);
  } finally {
    server.close();
    w.done();
  }
});

test("sky.json: the ceiling is the 3D client's (player.js TUNE); every star and the moon's whole orbit are inside the ring's border; every star is in the air; the moon is too; zones draw rings in the air", () => {
  const d = SKY.doc;
  assert.equal(d.ceiling, TUNE.ceiling, "the ceiling");
  const [cx, cz] = [(d.bounds[0] + d.bounds[2]) / 2, (d.bounds[1] + d.bounds[3]) / 2];
  assert.ok(Math.hypot(d.moon.p[0] - cx, d.moon.p[2] - cz) + d.moon.r < RING.border - 50, "the moon goes round well inside the border (you can fly all round it)");
  for (const s of d.stars.list) assert.ok(Math.hypot(s.p[0] - cx, s.p[2] - cz) < RING.border - 50, `star ${s.id} is inside the border`);
  assert.ok(d.moon.p[1] + d.moon.r < d.ceiling, "the moon is under the ceiling");
  assert.ok(SKY.floorAt(d.moon.p[0], d.moon.p[2]) < d.moon.p[1] - d.moon.r, "and you can fly under and round it");
  const ids = new Set();
  for (const s of d.stars.list) {
    assert.ok(!ids.has(s.id), `star ids are unique (${s.id})`);
    ids.add(s.id);
    for (const at of [clockAt()(), clockAt()() + 4e7]) assert.ok(SKY.inAir(SKY.starAt(s, at), 4, at), `star ${s.id} is in the air (the Moon's Crown where the moon has taken it)`);
    assert.ok(s.p[1] >= d.space, `star ${s.id} is in space`);
    assert.ok(d.stars.groups[s.group], `star ${s.id}'s group is named`);
  }
  // a thousand draws (each ring expiring in turn): every ring lands in the air, from every zone
  let k = 1;
  const zones = new Set();
  // draw through spawn by expiring rings
  const clock = clockAt();
  const race2 = createRingRace({ db: store(clock).db, sky: SKY, clock, random: () => ((k = (k * 16807) % 2147483647) / 2147483647) });
  race2.attach({ all() {}, one() {}, where: () => [] });
  let last = race2.ring;
  for (let i = 0; i < 1000; i++) {
    clock.advance(d.rings.ttl * 1000);
    race2.tick();
    const r = race2.ring;
    zones.add(r.zone);
    assert.ok(SKY.inAir(r.p, d.rings.r, r.born), `ring ${i} at ${r.p} (${r.zone}) is in the air, out of the moon for its life`);
    assert.ok(Math.hypot(r.p[0] - last.p[0], r.p[1] - last.p[1], r.p[2] - last.p[2]) >= d.rings.gap, "never on top of the last");
    last = r;
  }
  assert.deepEqual([...zones].sort(), d.rings.zones.map((z) => z.id).sort(), "every zone draws");
});

test("launch pads: standing on one for the dwell lets the next climb go at launch speed, straight up its column; nowhere else, never sooner", async () => {
  const w = setup();
  try {
    const pad = SKY.doc.pads.list[0];
    const on = [pad.p[0], pad.p[1], pad.p[2]];
    const a = await w.join(7, [pad.p[0] + 30, 0, pad.p[2]]);
    const b = await w.join(8, [pad.p[0] + 30, 0, pad.p[2] + 3]);
    // a fast climb anywhere else is clamped, as ever
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: [pad.p[0] + 30, 6, pad.p[2]], ry: 0, a: 9 });
    assert.equal(a.ws.last("err")?.code, "clamped", "no launch off the pad");
    a.ws.clear();
    // walk onto the pad, and blast off a second later, before the dwell: clamped
    w.clock.advance(1000);
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: 1 });
    w.fly(a, on, 6);
    w.clock.advance(1000 - STEP);
    a.ws.msg({ t: "mv", p: on, ry: 1, a: 0 }); // standing there (a turn)
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: [on[0], on[1] + 7, on[2]], ry: 0, a: 9 });
    assert.equal(a.ws.last("err")?.code, "clamped", "too soon: the countdown isn't over");
    // back on the pad, wait out the dwell (no moves: standing still), then the blast: through at launch speed
    a.ws.clear();
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: on, ry: 0, a: 0 });
    w.clock.advance(SKY.doc.pads.dwell * 1000 - STEP);
    a.ws.msg({ t: "mv", p: on, ry: 1, a: 0 }); // (a last turn on the pad: the blast below comes 1/15 s after it)
    let y = on[1];
    for (let i = 0; i < 60; i++) {
      w.clock.advance(STEP);
      y += (100 * STEP) / 1000; // 100 m/s, far past the world's 30
      a.ws.msg({ t: "mv", p: [on[0], Math.round(y * 100) / 100, on[2]], ry: 0, a: 9 });
    }
    assert.equal(a.ws.of("err").length, 0, "the launch climbs unclamped");
    assert.ok(a.pl.p[1] > 390, `up to ${a.pl.p[1]}`);
    assert.ok(b.ws.of("launch").some((m) => m.id === a.pl.id && m.pad === pad.id), "the others see it begin");
    // drifting out of the column ends it: back to the usual limit
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: [on[0] + SKY.doc.pads.r + 12, y + 6, on[2]], ry: 0, a: 9 });
    assert.equal(a.ws.last("err")?.code, "clamped", "out of the column, the launch is over");
    assert.equal(a.pl.launch, null);
    assert.ok(LAUNCH_RISE >= 100);
  } finally {
    w.done();
  }
});
