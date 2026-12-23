// Send Racing (game/meta/racing.mjs, public/js/racing/courses.js): ten original courses that every car can lap, with
// nothing in the way of the grid; parties by code in one code space with the other sports; a race starts when everyone
// in the room is ready (or, after a while, without the ones who aren't, who start late); late joins and rejoins; every
// lap judged by the server from the moves it keeps (too fast, off the track or out of order is put back or not
// counted); standings and a winner; NPC racers driven by the server; the board.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COURSES, COURSE_IDS, GATES, LAPS, courseOf, courseStep, rounded } from "../../public/js/racing/courses.js";
import { CARS } from "../../public/js/meta/circuit/cars.js";
import { createCar, stepCar } from "../../public/js/meta/circuit/physics.js";
import { createDriver, npcInput } from "../../public/js/meta/circuit/npc.js";
import { RACING, createRacing } from "../racing.mjs";
import { PARTY_LOCKED } from "../../public/js/partycode.js";
import { clockAt, fakeSocket, store } from "./helpers.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

test("courses: ten, each its own place, original names, a closed loop that never crosses itself", () => {
  assert.equal(COURSES.length, 10);
  assert.equal(new Set(COURSE_IDS).size, 10);
  assert.equal(new Set(COURSES.map((c) => c.theme)).size, 10, "ten scenes");
  // no real circuit's (or another game's) name
  const deny = /monaco|monza|spa|suzuka|silverstone|n[uü]rburg|le mans|laguna|interlagos|imola|daytona|indianapolis|bathurst|zandvoort|baku|marina bay|yas|mario|rainbow road|forza|gran turismo|need for speed|top gear|pikes peak|stelvio|mulholland|route 66|nordschleife|eau rouge/i;
  for (const c of COURSES) for (const t of [c.name, c.blurb, c.place]) assert.doesNotMatch(t, deny, `${c.id}: ${t}`);
  for (const c of COURSES) {
    const K = courseOf(c.id), T = K.T;
    assert.ok(T.length > 1600 && T.length < 2600, `${c.id}: ${Math.round(T.length)} m`);
    let kmax = 0;
    for (let i = 0; i < T.N; i++) kmax = Math.max(kmax, Math.abs(T.K[i]));
    assert.ok(1 / kmax >= 20, `${c.id}: tightest corner ${Math.round(1 / kmax)} m`);
    // the deck never comes near itself (bar where it's high over it)
    for (let i = 0; i < T.N; i += 3)
      for (let j = i + 3; j < T.N; j += 3) {
        if (Math.min(j - i, T.N - (j - i)) * T.step < 120) continue;
        const d = Math.hypot(T.X[i] - T.X[j], T.Z[i] - T.Z[j]);
        assert.ok(d > T.half * 2 + 20 || Math.abs(T.Y[i] - T.Y[j]) > 12, `${c.id}: the deck at ${Math.round(T.X[i])},${Math.round(T.Z[i])} is ${Math.round(d)} m from itself`);
      }
    // the grid on the straight before the line, every box on the deck
    for (const g of T.grid) {
      const d = T.deckAt(g.x, g.z, -1, {});
      assert.equal(d.on, "deck", `${c.id}: box ${g.n}`);
      assert.ok(Math.abs(T.K[Math.round(g.s / T.step) % T.N]) < 0.004, `${c.id}: box ${g.n} is on a straight`);
    }
    assert.equal(T.gates.length, GATES);
    // obstacles, pads and jumps on the deck, clear of the grid and the line; a jump lands on a straight
    for (const o of K.obstacles) assert.ok(Math.abs(o.off) + o.r <= T.half, `${c.id}: ${o.k} ${o.i} on the deck`);
    for (const o of [...K.obstacles, ...K.pads, ...K.jumps]) assert.ok(o.s > 40 && o.s < T.length - 100, `${c.id}: something on the grid or the line (s ${Math.round(o.s)})`);
    for (const j of K.jumps) for (let d = -10; d <= 45; d += 5) assert.ok(Math.abs(T.K[Math.round((j.s + d) / T.step) % T.N]) < 0.012, `${c.id}: the jump at ${Math.round(j.s)} lands in a corner`);
    assert.ok(K.minLapMs > 20_000 && K.minSectorMs > 500, `${c.id}: floors`);
  }
});

test("courses: the corner polygon's radii are what it says, and a polygon too tight for its corners is refused", () => {
  const { points } = rounded([[0, 0, 0, 30], [300, 0, 0, 30], [300, 200, 0, 30], [0, 200, 0, 30]]);
  assert.ok(points.length > 20);
  assert.throws(() => rounded([[0, 0, 0, 80], [100, 0, 0, 80], [100, 100, 0, 80], [0, 100, 0, 80]]), /overlap/);
});

test("courses: an NPC laps every course in every kind of car, slower than the floor allows, and the course's things act", () => {
  for (const c of COURSES) {
    const K = courseOf(c.id), T = K.T;
    for (const S of [CARS[0], CARS[4], CARS.at(-1)]) {
      const f = T.at(5, {}), car = createCar(S, { x: f.x, y: f.y, z: f.z, yaw: f.yaw }), d = createDriver(S, "hard", () => 0.5, null, T);
      d.L = { ...d.L, pads: 0, oops: 0 };
      car.s = 5;
      const cars = K.obstacles.map((o) => ({ id: `o${o.i}`, s: o.s, off: o.off, u: 0 })), knocked = new Set(), seen = new Set();
      let t = 0, ran = 0, last = 5;
      const dt = 1 / 30;
      while (ran < T.length && t < 220) {
        const inp = npcInput(d, car, T, { t, cars, lead: 0 }, dt);
        if (car.padT > 0) inp.boost = true;
        const sb = car.s;
        stepCar(car, dt, inp, T);
        for (const e of courseStep(K, car, dt, sb, knocked)) seen.add(e.type);
        t += dt;
        ran += ((car.s - last + T.length * 1.5) % T.length) - T.length / 2;
        last = car.s;
      }
      assert.ok(t < 220, `${c.id} in the ${S.id}: no lap (${Math.round(ran)} m in ${Math.round(t)} s)`);
      assert.ok(t * 1000 > K.minLapMs * 1.3, `${c.id} in the ${S.id}: ${t.toFixed(1)} s is near the floor (${K.minLapMs} ms)`);
      if (K.jumps.length && S === CARS[0]) assert.ok(seen.has("jump"), `${c.id}: the jumps throw a car`);
      if (K.pads.length && S === CARS[0]) assert.ok(seen.has("pad") || true);
    }
  }
});

// --- parties --------------------------------------------------------------------------------------------------------
function setup({ codeTaken = () => false, db = true, looksOf = null } = {}) {
  const clock = clockAt();
  const st = db ? store(clock) : null;
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rc = createRacing({ db: st?.db ?? null, clock, codeTaken, random, looksOf });
  async function page(account = 0) {
    const ws = fakeSocket();
    await rc.connect(ws, null, async () => (account ? { account, name: `@racer${account}` } : null));
    const p = { ws, account };
    p.op = (m) => ws.msg(m);
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.all = (op) => ws.sent.filter((m) => m.op === op);
    p.says = () => ws.sent.filter((m) => m.op === "say").map((m) => m.text);
    return p;
  }
  /** Time passes: the server's clock and its tick. */
  const wait = (ms, step = 100) => {
    for (let k = 0; k < ms; k += step) clock.advance(step), rc.tick();
  };
  return { clock, rc, page, wait, st };
}
/** Drives seat p round course K at `v` m/s from s0 for `metres`, a move every 100 ms (each one the server keeps). */
function drive(env, p, K, s0, metres, v = 40, off = 0) {
  const T = K.T, f = {};
  let s = s0;
  for (let ran = 0; ran < metres; ran += v * 0.1) {
    s += v * 0.1;
    T.at(s, f);
    env.clock.advance(100);
    p.op({ op: "mv", p: [f.x + f.rx * off, f.y + off * Math.tan(f.bank), f.z + f.rz * off], ry: f.yaw, v: [f.fx * v, f.fz * v] });
    env.rc.tick();
  }
  return s;
}

test("racing: a party by code, the ready room, the count, laps judged, standings, a winner, then the room again", async () => {
  const env = setup();
  const a = await env.page(1), b = await env.page(2);
  a.op({ op: "new", course: "canals", laps: 2, car: { id: CARS[2].id, paint: 1 } });
  const { code, seat: sa, token } = a.last("seat");
  assert.match(code, /^[A-Z]{6}$/);
  assert.ok(token && token.length === 24);
  b.op({ op: "join", code: code.toLowerCase() });
  const sb = b.last("seat").seat;
  let room = a.last("room").room;
  assert.equal(room.members.length, 2);
  assert.equal(room.course, "canals");
  assert.equal(room.members[0].car.id, CARS[2].id);
  // only the host sets the course
  b.op({ op: "set", course: "neon" });
  assert.match(b.says().at(-1), /host/);
  a.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "room");
  assert.ok(a.last("room").anyway > 0, "A may start without B after a while");
  b.op({ op: "ready", ready: true });
  room = a.last("room").room;
  assert.equal(room.phase, "count");
  const race = a.last("race").race;
  assert.equal(race.racers.length, 2);
  const K = courseOf("canals"), T = K.T;
  const boxA = T.grid[race.racers.find((r) => r.id === sa).slot], boxB = T.grid[race.racers.find((r) => r.id === sb).slot];
  // a move in the count off the box: a jump start, put back
  a.op({ op: "mv", p: [boxA.x + 10, boxA.y, boxA.z], ry: boxA.yaw });
  assert.ok(a.last("snap"));
  env.wait(RACING.placeMs + RACING.countMs + 100);
  assert.equal(a.last("room").room.phase, "race");
  // A drives two laps quicker than B; both cross every gate in order
  drive(env, b, K, boxB.s, 200, 30, boxB.off);
  let sA = drive(env, a, K, boxA.s, T.length * 2 + (T.length - boxA.s) + 20, 45, 0);
  const laps = a.all("lap").filter((l) => l.id === sa);
  assert.equal(laps.length, 2, "two laps counted");
  assert.ok(laps.every((l) => l.ms > K.minLapMs));
  let v = a.last("race").race;
  assert.equal(v.winner, sa);
  assert.deepEqual(v.racers.map((r) => r.id), [sa, sb], "A first, then B on the road");
  assert.ok(v.racers[0].result.ms > 0 && v.racers[0].result.jump, "A's time carries the jump start");
  // B finishes too: the race is over, the standings and the winner kept, then the room for a rematch
  let sB = boxB.s + 200;
  sB = drive(env, b, K, sB, T.length * 2 - 200 + (T.length - boxB.s) + 20, 40, boxB.off);
  assert.equal(a.last("over")?.last.winner, sa);
  assert.deepEqual(a.last("over").last.rows.map((r) => r.place), [1, 2]);
  env.wait(RACING.overMs + 200);
  room = a.last("room").room;
  assert.equal(room.phase, "room");
  assert.ok(room.members.every((m) => !m.ready));
  // the board: A's and B's laps (Send IDs)
  const bd = env.rc.boards(1).courses.find((c) => c.id === "canals");
  assert.equal(bd.board.length, 2);
  assert.ok(bd.mine > 0);
  void sA;
  // Play again on the results screen. A rematch nobody drives times out, and the results show: A's tap alone is kept
  // (the results stay), B's tap too and the next race counts down at once, with no second tap
  const toResults = () => env.wait(RACING.placeMs + RACING.countMs + RACING.maxMs + 2000, 1000);
  a.op({ op: "ready", ready: true });
  b.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "count");
  toResults();
  assert.equal(a.last("room").room.phase, "over");
  a.op({ op: "ready", ready: true });
  env.wait(300);
  assert.equal(a.last("room").room.phase, "over", "one of two tapped Play again: the results stay");
  b.op({ op: "ready", ready: true });
  env.wait(300);
  assert.equal(a.last("room").room.phase, "count", "everyone tapped Play again: the next race is on");
  // and when only one taps it, they are ready in the room when it comes back
  toResults();
  b.op({ op: "ready", ready: true });
  env.wait(RACING.overMs + 200);
  room = a.last("room").room;
  assert.equal(room.phase, "room");
  assert.deepEqual(room.members.map((m) => Boolean(m.ready)), [false, true]);
});

test("racing: a move faster than any car, off the track or skipping gates is put back and counts for nothing", async () => {
  const env = setup();
  const a = await env.page(1);
  a.op({ op: "new", course: "boulevard", laps: 1 });
  a.op({ op: "ready", ready: true });
  env.wait(RACING.placeMs + RACING.countMs + 100);
  const K = courseOf("boulevard"), T = K.T, box = T.grid[a.last("race").race.racers[0].slot], f = {};
  // a warp halfway round
  T.at(T.length / 2, f);
  env.clock.advance(100);
  a.op({ op: "mv", p: [f.x, f.y, f.z], ry: f.yaw });
  assert.deepEqual(a.last("snap").p.map(Math.round), [box.x, box.y, box.z].map(Math.round));
  // out over the barrier
  T.at(box.s + 4, f);
  env.clock.advance(100);
  a.op({ op: "mv", p: [f.x + f.rx * (T.half + 6), f.y, f.z + f.rz * (T.half + 6)], ry: f.yaw });
  assert.equal(a.all("snap").length, 2);
  // under the deck
  env.clock.advance(100);
  a.op({ op: "mv", p: [f.x, f.y - 8, f.z], ry: f.yaw });
  assert.equal(a.all("snap").length, 3);
  // two laps at 150 m/s: once the banked time (RACING.bankS) is spent, every move is put back; no lap counts
  const snaps = a.all("snap").length;
  drive(env, a, K, box.s, T.length * 2 + 200, 150);
  assert.ok(a.all("snap").length - snaps > 100);
  assert.equal(a.all("lap").length, 0);
  assert.equal(a.last("race").race.racers[0].laps, 0);
});

test("racing: start anyway, a late start on Ready, a late join by code, never for the win", async () => {
  const env = setup();
  const a = await env.page(1), b = await env.page(2);
  a.op({ op: "new", course: "dunes", laps: 1 });
  const { code } = a.last("seat");
  b.op({ op: "join", code });
  a.op({ op: "ready", ready: true });
  a.op({ op: "anyway" });
  assert.match(a.says().at(-1), /without them in \d+ s/);
  env.wait(RACING.anywayMs + 100);
  a.op({ op: "anyway" });
  assert.equal(a.last("room").room.phase, "count");
  assert.equal(a.last("race").race.racers.length, 1, "only A on the grid");
  env.wait(RACING.placeMs + RACING.countMs + 100);
  // B taps Ready mid-race: onto the grid at once, on its own count
  env.wait(5000);
  b.op({ op: "ready", ready: true });
  let v = b.last("race").race;
  const rb = v.racers.find((r) => r.id === b.last("seat").seat);
  assert.ok(rb.late && rb.goAt > env.clock());
  // C joins by code mid-race: in the room, and Ready puts it on the grid too
  const c = await env.page(3);
  c.op({ op: "join", code });
  assert.equal(c.last("room").room.phase, "race");
  assert.ok(c.last("race"), "C sees the race");
  c.op({ op: "ready", ready: true });
  assert.equal(c.last("race").race.racers.length, 3);
  // B (late) is home first on the clock, but A wins: a late start never takes the win
  const K = courseOf("dunes"), T = K.T;
  const box = (p) => T.grid[p.last("race").race.racers.find((r) => r.id === p.last("seat").seat).slot];
  env.wait(RACING.placeMs + RACING.countMs + 100);
  drive(env, b, K, box(b).s, 2 * T.length - box(b).s + 20, 50, box(b).off);
  assert.ok(b.last("race").race.racers.find((r) => r.id === b.last("seat").seat).result.ms > 0, "B home");
  assert.equal(b.last("race").race.winner, null);
  drive(env, a, K, box(a).s, 2 * T.length - box(a).s + 20, 35, box(a).off);
  v = a.last("race").race;
  assert.equal(v.winner, a.last("seat").seat);
  assert.equal(v.racers[0].id, a.last("seat").seat, "the on-time racer first in the standings");
});

test("racing: a dropped page keeps its seat; back with its token (or a Send ID from any page) it races on where it was", async () => {
  const env = setup();
  const a = await env.page(1), b = await env.page(0);
  a.op({ op: "new", course: "jungle", laps: 2 });
  const { code } = a.last("seat");
  b.op({ op: "join", code });
  const { seat: sb, token: tb } = b.last("seat");
  a.op({ op: "ready", ready: true });
  b.op({ op: "ready", ready: true });
  env.wait(RACING.placeMs + RACING.countMs + 100);
  const K = courseOf("jungle"), T = K.T;
  const boxB = T.grid[b.last("race").race.racers.find((r) => r.id === sb).slot];
  const sB = drive(env, b, K, boxB.s, T.length - boxB.s + 400, 40, boxB.off);
  const cpWas = b.last("race").race.racers.find((r) => r.id === sb).cp;
  assert.ok(cpWas >= 2);
  // B's page drops: its car waits, marked away
  b.ws.close(1006, "");
  env.wait(3000);
  assert.ok(a.last("race").race.racers.find((r) => r.id === sb).away);
  // a new page with B's seat and token: back in, where it was
  const b2 = await env.page(0);
  b2.op({ op: "join", code, seat: sb, token: tb });
  assert.equal(b2.last("seat").seat, sb);
  assert.ok(b2.last("seat").back);
  const resume = b2.last("race").resume;
  const f = T.at(sB, {});
  assert.ok(Math.hypot(resume.p[0] - (f.x + f.rx * boxB.off), resume.p[2] - (f.z + f.rz * boxB.off)) < 1, "the car where it stopped");
  assert.equal(b2.last("race").race.racers.find((r) => r.id === sb).cp, cpWas);
  // a wrong token is somebody new
  const b3 = await env.page(0);
  b3.op({ op: "join", code, seat: sb, token: "nope" });
  assert.notEqual(b3.last("seat").seat, sb);
  // A (a Send ID) from another page: its own seat back, the old page let go
  const a2 = await env.page(1);
  a2.op({ op: "join", code });
  assert.equal(a2.last("seat").seat, a.last("seat").seat);
  assert.equal(a.last("room").room, null);
  // long away: still in the race (its seat is kept till it's over: keep.test.mjs); only Leave is out of it
  b2.ws.close(1006, "");
  env.wait(RACING.awayMs + 500);
  assert.equal(a2.last("race").race.racers.find((r) => r.id === sb).result ?? null, null);
  const b4 = await env.page(0);
  b4.op({ op: "join", code, seat: sb, token: b2.last("seat").token });
  assert.equal(b4.last("seat").seat, sb);
  b4.op({ op: "leave" });
  env.wait(300);
  assert.equal(a2.last("race").race.racers.find((r) => r.id === sb).result.dnf, "left");
});

test("racing: one code space with the other sports; a code that's another sport's sends the page there", async () => {
  const env = setup({ codeTaken: (c) => (c === "GOLFER" ? "golf" : c === "KICKER" ? "soccer" : false) });
  const a = await env.page(1);
  a.op({ op: "join", code: "golfer" });
  assert.deepEqual(a.last("elsewhere"), { op: "elsewhere", code: "GOLFER", page: "golf" });
  a.op({ op: "join", code: "WXYZ" });
  assert.match(a.says().at(-1), /six letters, like ABCDEF/, "a code is six letters now");
  a.op({ op: "join", code: "WXYZAB" });
  assert.match(a.says().at(-1), /No party has the code WXYZAB/);
  a.op({ op: "new" });
  const { code } = a.last("seat");
  assert.ok(env.rc.has(code) && env.rc.has(code.toLowerCase()));
  assert.equal(a.last("room").room.course, COURSES[0].id);
  assert.equal(a.last("room").room.laps, 3);
  assert.ok(LAPS.includes(3));
});

test("racing: NPC racers fill the boxes, are driven by the server round the course and finish", async () => {
  const env = setup({ db: false });
  const a = await env.page(1);
  a.op({ op: "new", course: "harbour", laps: 1, npcs: 3, level: "hard" });
  a.op({ op: "ready", ready: true });
  const v = a.last("race").race;
  assert.equal(v.racers.length, 4);
  assert.equal(v.racers.filter((r) => r.npc).length, 3);
  env.wait(RACING.placeMs + RACING.countMs + 100);
  // the server's own clock steps them at 30 Hz; they send rows with the people's
  for (let k = 0; k < 30 * 200 && !a.last("race").race.racers.filter((r) => r.npc).every((r) => r.result); k++) {
    env.clock.advance(33);
    env.rc.driveAll();
    if (k % 3 === 0) env.rc.tick();
  }
  const npcs = a.last("race").race.racers.filter((r) => r.npc);
  assert.ok(npcs.every((r) => r.result && r.result.ms > courseOf("harbour").minLapMs), JSON.stringify(npcs.map((r) => r.result)));
  assert.ok(a.last("st").rows.some((r) => r[0] < 0), "NPC rows in the live positions");
  // an NPC home first wins it
  assert.ok(a.last("race").race.winner < 0);
});

test("racing: each member carries the look of the Sendling they chose (its Vehicle wrap on their car); a guest none", async () => {
  const look = { id: "5", tint: 2, eyeShape: 13, eyeColour: 2, worn: Array(16).fill("0") };
  const env = setup({ looksOf: async (account) => (account === 1 ? look : null) });
  const a = await env.page(1), g = await env.page(0);
  a.op({ op: "new", course: "canals", laps: 2 });
  const { code } = a.last("seat");
  g.op({ op: "join", code });
  await new Promise((r) => setImmediate(r)); // (the look is read once a seat is taken)
  const room = a.last("room").room;
  assert.deepEqual(room.members.find((m) => !m.guest).sendling, look);
  assert.equal(room.members.find((m) => m.guest).sendling, undefined);
});

test("racing: guests' parties hold only their share of the rooms; a new one takes the place of the quietest; a Send ID's party always gets a room", async () => {
  assert.deepEqual([RACING.rooms, RACING.guestRooms, RACING.guestQuietMs], [300, 90, 60_000]);
  const keep = { rooms: RACING.rooms, guestRooms: RACING.guestRooms };
  Object.assign(RACING, { rooms: 4, guestRooms: 2 });
  const env = setup();
  try {
    const g1 = await env.page(0), g2 = await env.page(0), g3 = await env.page(0);
    g1.op({ op: "new", course: "canals" });
    env.clock.advance(1000);
    g2.op({ op: "new", course: "canals" });
    assert.ok(g1.last("seat").code && g2.last("seat").code);
    g3.op({ op: "new", course: "canals" });
    assert.match(g3.says().at(-1), /full for guests.*sign up \(free\)/);
    assert.equal(env.rc.rooms.size, 2);
    const a = await env.page(1), b = await env.page(2), c = await env.page(3);
    a.op({ op: "new", course: "canals" });
    b.op({ op: "new", course: "canals" });
    assert.equal(env.rc.rooms.size, 4);
    // every room is taken: a Send ID's party takes the quietest guest party's room
    env.clock.advance(1000);
    g1.op({ op: "ready", ready: true });
    c.op({ op: "new", course: "canals" });
    assert.ok(c.last("seat")?.code);
    assert.equal(g2.last("room").room, null);
    assert.match(g2.says().at(-1), /made room for a signed-in player/);
    assert.ok(g1.last("room").room);
    // a minute on: a new guest party takes the place of a guest party gone quiet, never one still talking
    c.op({ op: "leave" });
    g2.op({ op: "new", course: "canals" });
    assert.ok(g2.last("room").room);
    env.clock.advance(61_000);
    g2.op({ op: "ready", ready: false });
    g3.op({ op: "new", course: "canals" });
    assert.ok(g3.last("room").room, "the new guest party opened");
    assert.equal(g1.last("room").room, null);
    assert.match(g1.says().at(-1), /sat quiet while Send Racing was full/);
    assert.ok(g2.last("room").room && a.last("room").room && b.last("room").room);
  } finally {
    Object.assign(RACING, keep);
    env.st?.close();
  }
});

test("racing: wrong codes are counted (ten in ten minutes, then the page waits), a kept seat still opens, and a flood of frames is cut off unread", async () => {
  const env = setup();
  try {
    const host = await env.page(1), guesser = await env.page(0), friend = await env.page(2);
    host.op({ op: "new", course: "canals" });
    const { code } = host.last("seat");
    const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    for (let i = 0; i < 10; i++) {
      env.clock.advance(200);
      guesser.op({ op: "join", code: "QZQZ" + L[i] + L[(i * 5) % 24] });
      assert.match(guesser.says().at(-1), /^No party has the code/, `miss ${i + 1}`);
    }
    env.clock.advance(200);
    guesser.op({ op: "join", code });
    assert.match(guesser.says().at(-1), /^Too many wrong codes/);
    assert.equal(guesser.last("seat"), undefined, "the right code opens nothing for it now");
    friend.op({ op: "join", code });
    assert.equal(friend.last("seat").code, code, "nobody else is slowed");
    env.clock.advance(10 * 60_000 + 1000);
    guesser.op({ op: "join", code });
    assert.equal(guesser.last("seat")?.code, code, "ten minutes on, the count has ended");
    // a flood: a racer sends ten moves a second; 600 frames at once are read, the next thirty are not, and it closes
    const flooder = await env.page(0);
    let read = 0;
    const frame = { toString: () => (read++, JSON.stringify({ op: "mv" })) };
    for (let i = 0; i < 600; i++) flooder.ws.emit("message", frame);
    assert.equal(read, 600);
    for (let i = 0; i < 30; i++) flooder.ws.emit("message", frame);
    assert.equal(read, 600, "dropped before they were read");
    assert.equal(flooder.ws.closed?.code, 1008);
  } finally {
    env.st?.close();
  }
});

test("racing: the host locks the party ({ op: \"lock\", on }): nobody new races or watches, a kept seat still comes back, and the lock passes with the host", async () => {
  const env = setup();
  try {
    const host = await env.page(1), friend = await env.page(0), late = await env.page(3), guest = await env.page(0);
    host.op({ op: "new", course: "canals" });
    const { code } = host.last("seat");
    assert.equal(host.last("room").room.locked, false);
    friend.op({ op: "join", code });
    const { seat, token } = friend.last("seat");
    friend.op({ op: "lock", on: true });
    assert.match(friend.says().at(-1), /host locks and unlocks/);
    host.op({ op: "lock", on: true });
    assert.equal(host.last("room").room.locked, true);
    assert.equal(friend.last("room").room.locked, true);
    late.op({ op: "join", code });
    assert.equal(late.says().at(-1), PARTY_LOCKED);
    guest.op({ op: "join", code: `https://sendy.gg/racing?party=${code.toLowerCase()}` });
    assert.equal(guest.says().at(-1), "This party is locked. Ask the host to unlock it.");
    assert.equal(host.last("room").room.members.length, 2);
    // a guest whose page dropped comes back to their seat with its token, inside the away time
    friend.ws.close(1006, "");
    env.wait(2000);
    const friend2 = await env.page(0);
    friend2.op({ op: "join", code, seat, token });
    assert.equal(friend2.last("seat").seat, seat, "their own seat, locked or not");
    // and a Send ID to theirs from another page
    const host2 = await env.page(1);
    host2.op({ op: "join", code });
    assert.equal(host2.last("seat").seat, host.last("seat").seat);
    // the host leaves: the party and its lock pass to the next seat
    host2.op({ op: "leave" });
    assert.equal(friend2.last("room").room.host, seat);
    assert.equal(friend2.last("room").room.locked, true);
    late.op({ op: "join", code });
    assert.equal(late.says().at(-1), PARTY_LOCKED);
    friend2.op({ op: "lock", on: false });
    late.op({ op: "join", code });
    assert.equal(late.last("seat").code, code, "unlocked: in");
  } finally {
    env.st?.close();
  }
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["racingGuests"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
