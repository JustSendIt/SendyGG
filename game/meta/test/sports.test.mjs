// Send Sports (UNIVERSE.md §4 "Send Sports"): where the stadium islands stand, every sport's rules played out by NPCs
// at every level, the scoring that has to be exact (tennis, bowling, volleyball), the odds' ranges, and the server's
// party rooms by code: joining, sides, ready, matches, rematches, ratings, leavers.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CENTER, FIELD_IDS, HOSTS, STADIUMS, stadiumOfSport, bowlDist, fieldOf, fieldToWorld, groundAt, islandIn, standsAt, standsTop, stadiumAt, toLocal, toWorld, worldToField } from "../../public/js/meta/sports/stadiums.js";
import { RULES, SPORT_IDS } from "../../public/js/meta/sports/rules/index.js";
import { LEVEL_IDS, TICK, raceP } from "../../public/js/meta/sports/core.js";
import { frameTotals } from "../../public/js/meta/sports/rules/bowling.js";
import { COURSE } from "../../public/js/meta/jetski/course.js";
import { mountainsOf } from "../../public/js/meta/ski/resort.js";
import { loadSky } from "../rings.mjs";
import { SPORTS, createSports } from "../sports.mjs";
import { CODE_MISSES, createCodeMisses, missKeys } from "../codemiss.mjs";
import { FRAMES } from "../frames.mjs";
import { PARTY_LOCKED } from "../../public/js/partycode.js";
import { clockAt, fakeSocket, store } from "./helpers.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const seg = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

test("sports: every stadium island stands in open sea: off the islands, the gondolas, the jet ski course and the mountains", () => {
  const [x0, z0, x1, z1] = SKY.doc.bounds, M = mountainsOf(SKY.doc);
  assert.deepEqual(CENTER, M.center);
  const docks = M.areas.map((A) => [A.spots.gondola.x, A.spots.gondola.z]);
  for (const st of STADIUMS) {
    const [x, z] = st.at, boxD = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
    assert.ok(boxD > st.R + 20, `${st.id}: ${boxD.toFixed(0)} m from the islands' bounds`);
    assert.ok(Math.hypot(x - CENTER[0], z - CENTER[1]) + st.R < 555, `${st.id} reaches the mountains`);
    for (const d of docks) assert.ok(seg(x, z, 0, -36.5, d[0], d[1]) > st.R + 25, `${st.id} under a Sky Gondola`);
    for (const g of COURSE.gates) assert.ok(Math.hypot(x - g.x, z - g.z) > st.R + 40, `${st.id} on the Jet Ski Course`);
    for (const o of STADIUMS) if (o !== st) assert.ok(Math.hypot(x - o.at[0], z - o.at[1]) > st.R + o.R + 30, `${st.id} and ${o.id} too close`);
    // the main gate faces the islands' centre, and the bowl fits on its island
    const [gx, gz] = toWorld(st, 0, -1);
    assert.ok(Math.hypot(gx - CENTER[0], gz - CENTER[1]) < Math.hypot(x - CENTER[0], z - CENTER[1]));
    // (its farthest point: out from the middle of a corner's round by the corner's radius and the stands' depth)
    const b = st.bowl, far = Math.hypot(b.ax - b.rc, b.az - b.rc) + b.rc + b.depth + 1.2;
    assert.ok(far < st.R - 2, `${st.id}'s bowl hangs off its island`);
  }
  assert.equal(FIELD_IDS.length, 11);
  // every sport has a stadium: its own island's, or a host's (Send Football plays in The Sendium)
  assert.deepEqual(SPORT_IDS.sort(), [...STADIUMS.filter((s) => s.sport).map((s) => s.sport), ...Object.keys(HOSTS)].sort());
  // and every stadium a door: its sport's page, or its own (the Send Colosseum's)
  for (const st of STADIUMS) assert.ok(st.sport || st.page, `${st.id}: no door`);
  for (const [sport, host] of Object.entries(HOSTS)) assert.equal(stadiumOfSport(sport).sport, host);
});

test("sports: frames round-trip, the stands step up a tier at a time, gates cut them, the island ends at its edge", () => {
  for (const id of FIELD_IDS) {
    const f = fieldOf(id), w = fieldToWorld(f, 3.2, -7.5), [fx, fz] = worldToField(f, w.x, w.z);
    assert.ok(Math.abs(fx - 3.2) < 1e-9 && Math.abs(fz + 7.5) < 1e-9, id);
  }
  for (const st of STADIUMS) {
    const b = st.bowl, [lx, lz] = toLocal(st, ...toWorld(st, 1.5, -2));
    assert.ok(Math.abs(lx - 1.5) < 1e-9 && Math.abs(lz + 2) < 1e-9);
    assert.equal(standsAt(st, 0, 0), 0, `${st.id}: the field is flat`);
    // out through the stands clear of the gates (the bowling hall: behind the lanes), one rise a step
    const ux = b.seats === "back" ? 0 : -0.3, uz = b.seats === "back" ? -1 : 0.954, ox = b.seats === "back" ? -6 : 0;
    const at = (d) => {
      let lo = 0, hi = 200;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        if (bowlDist(b, ox + ux * m, uz * m) < d) lo = m;
        else hi = m;
      }
      return [ox + ux * lo, uz * lo];
    };
    let prev = 0;
    for (let d = 0.05; d < b.depth; d += b.step) {
      const h = standsAt(st, ...at(d));
      // (the ball park's outfield: a wall the field can't step onto, and a walk behind it level with its top)
      if (b.porch && d < b.porch.rows * b.step) {
        assert.equal(h, b.porch.h, `${st.id}: the walk behind the wall`);
        prev = h;
        continue;
      }
      assert.ok(h - prev <= b.rise + 1e-9, `${st.id}: a tier of ${h - prev} m`);
      prev = h;
    }
    assert.equal(prev, standsTop(st));
    assert.equal(standsAt(st, 0, -(b.az + 2)), 0, `${st.id}: the main gate cuts the stands`);
    const [ex, ez] = toWorld(st, 0, -(st.R + 6));
    assert.equal(groundAt(ex, ez), null);
    assert.equal(stadiumAt(st.at[0], st.at[1]), st);
    assert.ok(islandIn(st, st.at[0], st.at[1]) > 0);
  }
});

test("sports: every sport plays out to a result at every level (NPCs on both sides), the same for a seed", () => {
  const sizes = { soccer: [1, 5, 11], hockey: [2, 6], hoops: [1, 5], tennis: [1, 2], volley: [2, 6], slugger: [9], bowling: [1, 2], putt: [1, 2], football: [5, 11] };
  for (const sport of SPORT_IDS) {
    const R = RULES[sport];
    for (const level of LEVEL_IDS)
      for (const size of sizes[sport]) {
        const S = R.create({ size, level, seed: 3 });
        let n = 0;
        const max = (R.SPORT.minutes * 4 + 10) * 60 * 30;
        while (!R.result(S).over && n < max) R.step(S, {}, TICK), n++;
        const res = R.result(S);
        assert.ok(res.over, `${sport} ${size} ${level} never ended (${Math.round(n / 30)} s)`);
        assert.ok([0, 1, -1].includes(res.winner));
        if (!R.SPORT.draws) assert.notEqual(res.winner, -1, `${sport} can't end level`);
        const [p, d] = R.liveP(S, 0.5);
        assert.ok(p >= 0 && p <= 1 && d >= 0 && d <= 1);
        if (sport === "soccer" && size === 5 && level === "pro") {
          // the same seed plays the same match
          const T = R.create({ size, level, seed: 3 });
          for (let k = 0; k < n; k++) R.step(T, {}, TICK);
          assert.deepEqual(R.result(T), res);
        }
      }
  }
});

test("sports: snapshots carry every athlete and the ball; humans are keyed; an input moves your athlete", () => {
  for (const sport of SPORT_IDS) {
    const R = RULES[sport], S = R.create({ size: R.SPORT.sizes[0], level: "pro", sides: [[{ key: "9", name: "Ada" }], []], seed: 1 });
    const s = R.snap(S);
    assert.equal(s.a.length, S.ath.length * 5, sport);
    assert.equal(s.b.length, 3);
    assert.equal(typeof s.h["9"], "number", sport);
    assert.doesNotThrow(() => JSON.stringify(s));
  }
  const R = RULES.soccer, S = R.create({ size: 3, sides: [[{ key: "9", name: "Ada" }], []], seed: 2 });
  R.call(S, 0, "go"); // the game plan as it is: kick off
  for (let k = 0; k < 60; k++) R.step(S, {}, TICK); // kick-off
  const me = S.ath[S.humans[0].ath], x0 = me.x;
  for (let k = 0; k < 30; k++) R.step(S, { 9: { x: 1, z: 0, k: 8 } }, TICK);
  assert.ok(S.ath[S.humans[0].ath].x > x0 + 2, "the stick runs you across");
});

test("sports: tennis is no-ad Fast4 with a tiebreak to 5; volleyball is rally scoring to 15 by 2; bowling counts the real way", () => {
  const T = RULES.tennis.create({ size: 1, seed: 1 });
  // the internal point: a game at 40–40 goes on the next point (no-ad)
  T.pts = [3, 3];
  const step = (w) => {
    T.ph = "rally";
    T.rally = { last: w, bounces: 1, hits: 1, at: 0 }; // w hit it and it bounced once in: a second bounce is w's point
    T.ball.y = 0.5;
    T.ball.vy = -1;
    // a second bounce on the loser's side gives the winner the point
    const R = RULES.tennis;
    Object.assign(T.ball, { x: 0, y: 0.034, z: w === 0 ? 5 : -5, vx: 0, vy: -0.5, vz: 0 });
    R.step(T, {}, TICK);
  };
  step(0);
  assert.deepEqual(T.games, [1, 0]);
  assert.deepEqual(T.pts, [0, 0]);
  T.games = [3, 3];
  T.tb = true;
  T.pts = [4, 4];
  step(1);
  assert.equal(T.over, true);
  assert.equal(T.winner, 1);
  assert.equal(raceP(14, 14, 15, 2, 0.5).toFixed(3), "0.500");
  assert.equal(raceP(15, 13, 15, 2, 0.5), 1);
  assert.equal(frameTotals(Array(12).fill(10)).at(-1), 300);
  assert.equal(frameTotals(Array(21).fill(5)).at(-1), 150);
  assert.equal(frameTotals(Array(20).fill(0)).at(-1), 0);
  assert.equal(frameTotals([10, 3, 4, ...Array(16).fill(0)]).at(-1), 24);
  assert.equal(frameTotals([7, 3, 4, 2, ...Array(16).fill(0)]).at(-1), 20);
  assert.deepEqual(frameTotals([10, 10]), [null]); // a strike waits for its next two balls
});

/** A sports server over a store, and pages joining it (a Send ID's, or a guest's with account 0). */
function sports({ golfCodes = [] } = {}) {
  const clock = clockAt(), st = store(clock);
  let seed = 3;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sp = createSports({ db: st.db, clock, random, codeTaken: (c) => golfCodes.includes(c) });
  const join = async (account, name = account ? `@p${account}` : "Guest") => {
    const ws = { sent: [], send(x) { this.sent.push(JSON.parse(x)); }, on() {}, ping() {} };
    const pl = await sp.connect(ws, {}, async () => (account ? { account, name } : null));
    return pl;
  };
  const of = (pl, op) => pl.ws.sent.filter((m) => m.op === op);
  const room = (pl) => of(pl, "room").at(-1)?.room;
  const send = (pl, m) => (clock.advance(300), sp.onMsg(pl, m));
  return { clock, sp, join, of, room, send, done: () => st.close() };
}

test("sports: every one is played by as many a side as the professionals put on the field", () => {
  const pro = { soccer: 11, football: 11, slugger: 9, hockey: 6, hoops: 5, volley: 6 };
  for (const [id, n] of Object.entries(pro)) {
    assert.deepEqual([RULES[id].SPORT.sizes, RULES[id].SPORT.real], [[n, n], n], id);
    const S = RULES[id].create({ size: n, level: "pro", sides: [[], []], seed: 3 });
    assert.deepEqual([0, 1].map((side) => S.ath.filter((a) => a.side === side).length), [n, n], id);
  }
  assert.deepEqual([RULES.tennis.SPORT.sizes, RULES.tennis.SPORT.real], [[1, 2], 1], "singles or doubles");
  assert.deepEqual(RULES.bowling.SPORT.sizes, [1, 4]);
});
test("sports rooms: a party by its code (any case, spaces; never a link), sides, everyone ready starts it, snapshots to all, then the room again; Send IDs' ratings move", async () => {
  const w = sports();
  try {
    const a = await w.join(7), b = await w.join(8), g = await w.join(0);
    assert.equal(w.of(g, "hello")[0].guest, true);
    w.send(a, { op: "new", sport: "hoops", size: 2, level: "rookie" });
    const code = w.room(a).code;
    assert.match(code, /^[A-Z]{6}$/);
    w.send(b, { op: "join", code: ` ${code.slice(0, 2).toLowerCase()} ${code.slice(2)} `, sport: "hoops" });
    w.send(g, { op: "join", code: `https://sendy.gg/basketball?party=${code}`, sport: "hoops" });
    assert.equal(w.room(g), undefined, "a link is no code");
    w.send(g, { op: "join", code, sport: "hoops" });
    let r = w.room(a);
    assert.deepEqual(r.members.map((m) => [m.name, m.side]), [["@p7", 0], ["@p8", 1], ["Guest", 0]]);
    // five a side, whatever a page asks for; and nobody but the host sets anything
    assert.equal(r.size, 5);
    w.send(b, { op: "set", size: 1 });
    assert.match(w.of(b, "say").at(-1).text, /host/);
    w.send(a, { op: "set", size: 1 });
    assert.equal(w.room(a).size, 5);
    w.send(g, { op: "side", side: 1 });
    assert.equal(w.room(a).members.find((m) => m.name === "Guest").side, 1);
    // ready, all three: it starts
    w.send(a, { op: "ready", ready: true });
    w.send(b, { op: "ready", ready: true });
    assert.equal(w.room(a).phase, "room");
    w.send(g, { op: "ready", ready: true });
    r = w.room(b);
    assert.equal(r.phase, "live");
    assert.equal(r.live.roster.filter((x) => x.human).length, 3);
    assert.deepEqual([0, 1].map((side) => r.live.roster.filter((x) => x.side === side).length), [5, 5], "the places left are computer players'");
    // sticks in; snapshots out to everyone in it
    w.sp.onMsg(a, { op: "in", x: 0.5, z: 0, k: 8 });
    for (let k = 0; k < 4; k++) w.sp.tick();
    for (const p of [a, b, g]) assert.ok(w.of(p, "snap").length >= 2);
    // to the end (the rules' own tests play matches out): the result, then the room again, nobody ready
    Object.assign(w.sp.rooms.get(code).match.S, { over: true, winner: 0, score: [10, 4] });
    w.sp.tick();
    assert.equal(w.of(a, "over").length, 1);
    // the results screen's rows: the people (and each side of NPCs as one), the winner's XP
    const over = w.of(b, "over")[0];
    assert.deepEqual(over.players.filter((x) => !x.npc).map((x) => [x.name, x.side, x.guest]), [["@p7", 0, false], ["@p8", 1, false], ["Guest", 1, true]]);
    w.clock.advance(13_000);
    w.sp.tick();
    r = w.room(a);
    assert.equal(r.phase, "room");
    assert.ok(r.members.every((m) => !m.ready));
    assert.ok(r.last.line);
    const board = w.sp.board(7);
    assert.equal(board.mine[0].sport, "hoops");
    // the board: the winner's win (the loser has none to show; the guest is never on it), today's and all time
    assert.deepEqual(board.boards.hoops.map((x) => [x.account, x.won, x.played]), [[7, 1, 1]]);
    assert.deepEqual(w.sp.board(0, "today").boards.hoops.map((x) => x.account), [7]);
    // Play again on the results screen: one tap each. Whoever taps is ready when the room comes back; when everyone
    // has tapped, the rematch starts at once
    for (const p of [a, b, g]) w.send(p, { op: "ready", ready: true });
    assert.equal(w.room(a).phase, "live");
    Object.assign(w.sp.rooms.get(code).match.S, { over: true, winner: 1, score: [2, 3] });
    w.sp.tick();
    assert.equal(w.sp.rooms.get(code).phase, "over");
    w.send(a, { op: "ready", ready: true });
    w.sp.tick();
    assert.equal(w.sp.rooms.get(code).phase, "over", "one of three tapped Play again: the results stay");
    w.send(b, { op: "ready", ready: true });
    w.send(g, { op: "ready", ready: true });
    w.sp.tick();
    assert.equal(w.room(a).phase, "live", "everyone tapped Play again: the rematch is on, no second tap");
    // and when only some tap it, they are ready in the room when it comes back
    Object.assign(w.sp.rooms.get(code).match.S, { over: true, winner: 0, score: [5, 3] });
    w.sp.tick();
    w.send(b, { op: "ready", ready: true });
    w.clock.advance(13_000);
    w.sp.tick();
    r = w.room(a);
    assert.equal(r.phase, "room");
    assert.deepEqual(r.members.map((m) => m.ready), [false, true, false]);
  } finally {
    w.done();
  }
});

test("sports rooms: a wrong sport's code sends you to its page, a golf code to golf; full is full; a practice game starts at once; one who leaves mid-match is an NPC", async () => {
  const w = sports({ golfCodes: ["GOLFER"] });
  try {
    const a = await w.join(7), b = await w.join(8), c = await w.join(9);
    // (tennis is played as singles or doubles: a pair can't be made singles again while both are on it)
    w.send(a, { op: "new", sport: "tennis" });
    assert.equal(w.room(a).size, 1, "singles, unless the host picks doubles");
    w.send(a, { op: "set", size: 2 });
    w.send(c, { op: "join", code: w.room(a).code, sport: "tennis" });
    w.send(c, { op: "side", side: 0 });
    w.send(a, { op: "set", size: 1 });
    assert.match(w.of(a, "say").at(-1).text, /more than 1/);
    w.send(c, { op: "leave" });
    w.send(a, { op: "set", size: 1 });
    const code = w.room(a).code;
    assert.equal(w.room(a).size, 1);
    w.send(b, { op: "join", code, sport: "soccer" });
    assert.deepEqual(w.of(b, "elsewhere")[0], { op: "elsewhere", code, sport: "tennis" });
    w.send(b, { op: "join", code: "golfer", sport: "soccer" });
    assert.equal(w.of(b, "elsewhere")[1].page, "golf");
    w.send(b, { op: "join", code: "ZZZZ", sport: "tennis" });
    assert.match(w.of(b, "say").at(-1).text, /six letters, like ABCDEF/, "a code is six letters now (partycode.js)");
    w.send(b, { op: "join", code: "zz-zz zz", sport: "tennis" });
    assert.match(w.of(b, "say").at(-1).text, /No party has the code ZZZZZZ/, "any case, dashes and spaces");
    w.send(b, { op: "join", code, sport: "tennis" });
    w.send(c, { op: "join", code, sport: "tennis" });
    assert.match(w.of(c, "say").at(-1).text, /full/);
    // a practice game: a room of one, live at once, and nobody can join it
    w.send(c, { op: "solo", sport: "soccer", size: 5, level: "rookie" });
    const solo = w.room(c);
    assert.deepEqual([solo.phase, solo.live.size, solo.live.roster.length], ["live", 11, 22], "eleven a side");
    // mid-match, a leaver's athlete plays on as an NPC
    w.send(a, { op: "ready", ready: true });
    w.send(b, { op: "ready", ready: true });
    assert.equal(w.room(a).phase, "live");
    w.send(b, { op: "leave" });
    const M = w.sp.rooms.get(code).match;
    assert.equal(M.roster.filter((x) => x.human).length, 1);
    assert.ok(M.S.ath.some((x) => x.npc && x.key === String(b.id)), "a Sendy Universe NPC plays on in their place");
    // the NPC in their place wins it: a forfeit is on nobody's board for them (@p8, the away side here)
    Object.assign(M.S, { over: true, winner: 1, score: [1, 3] });
    w.sp.tick();
    assert.deepEqual(w.sp.board(0, "all").boards.tennis, [], "the leaver has no win from it");
    // the last one out closes the room
    w.send(a, { op: "leave" });
    assert.equal(w.sp.rooms.has(code), false);
  } finally {
    w.done();
  }
});

test("sports rooms: each side gets its own call card, never the other's; only its caller picks; a football play runs as called", async () => {
  const w = sports();
  try {
    const a = await w.join(7), b = await w.join(8), c = await w.join(9);
    w.send(a, { op: "new", sport: "football", size: 5, level: "pro" });
    const code = w.room(a).code;
    w.send(b, { op: "join", code, sport: "football" });
    w.send(c, { op: "join", code, sport: "football" });
    w.send(c, { op: "side", side: 0 });
    for (const p of [a, b, c]) w.send(p, { op: "ready", ready: true });
    const M = w.sp.rooms.get(code).match;
    for (let k = 0; k < 2; k++) w.sp.tick();
    // side 0 has the ball: its card is the playbook, side 1's the defenses; a defender never hears the play
    const offCard = w.of(a, "calls").at(-1), defCard = w.of(b, "calls").at(-1);
    assert.equal(offCard.c.kinds[0].kind, "off");
    assert.equal(offCard.mine, true);
    assert.equal(defCard.c.kinds[0].kind, "def");
    assert.ok(!JSON.stringify(w.of(b, "calls")).includes('"kind":"off"'));
    assert.equal(w.of(b, "snap").at(-1).s.call, "", "the huddle's call isn't in the snapshots");
    // the second player on a side sees the card but can't call
    const cCard = w.of(c, "calls").at(-1);
    assert.equal(cCard.mine, false);
    assert.equal(cCard.caller, "@p7");
    w.send(c, { op: "call", kind: "off", id: "deep" });
    assert.match(w.of(c, "say").at(-1).text, /@p7 calls/);
    // the caller picks; everyone on the side sees it at once; the defense picks its own
    w.send(a, { op: "call", kind: "off", id: "sweep" });
    assert.equal(w.of(c, "calls").at(-1).c.kinds[0].pick, "sweep");
    w.send(b, { op: "call", kind: "def", id: "zone" });
    assert.equal(M.S.dcall[1], "zone");
    w.send(b, { op: "call", kind: "off", id: "deep" }); // not the defense's to call
    assert.equal(M.S.call[0], "sweep");
    // the huddle waits (a human calls both sides); Snap snaps it, and the play is the one called
    for (let k = 0; k < 30; k++) w.sp.tick();
    assert.equal(M.S.ph, "pre");
    w.send(a, { op: "call", kind: "go" });
    assert.equal(M.S.ph, "play");
    assert.equal(M.S.play, "sweep");
  } finally {
    w.done();
  }
});

test("sports results: a bowling party's results carry each bowler's own game and card; the board keeps their best single game", async () => {
  const w = sports();
  try {
    const a = await w.join(7), b = await w.join(8);
    w.send(a, { op: "new", sport: "bowling", size: 1, level: "rookie" });
    const code = w.room(a).code;
    w.send(b, { op: "join", code, sport: "bowling" });
    w.send(a, { op: "ready", ready: true });
    w.send(b, { op: "ready", ready: true });
    const M = w.sp.rooms.get(code).match, S = M.S;
    // two games bowled to the end: 141 at home, 300 away
    const home = S.ath.find((x) => x.side === 0), away = S.ath.find((x) => x.side === 1);
    S.rolls[home.i] = [10, 9, 1, 8, 0, 10, 10, 3, 4, 0, 0, 9, 1, 10, 7, 2];
    S.rolls[away.i] = Array(12).fill(10);
    Object.assign(S, { over: true, winner: 1, score: [141, 300] });
    w.sp.tick();
    const over = w.of(a, "over")[0];
    assert.deepEqual(over.players.map((p) => [p.name, p.score]), [["@p7", 141], ["@p8", 300]]);
    assert.equal(over.players[0].detail, "card X 9/ 8- X X 3·4 -- 9/ X 7·2");
    assert.equal(over.players[1].detail, "card X X X X X X X X X XXX");
    assert.deepEqual(w.sp.board(0, "all").boards.bowling.map((r) => [r.account, r.best]), [[8, 300], [7, 141]]);
  } finally {
    w.done();
  }
});

test("sports rooms: guests' games hold only their share of the stadiums; a new guest game takes the place of the quietest; a Send ID's party always gets one", async () => {
  assert.deepEqual([SPORTS.rooms, SPORTS.guestRooms, SPORTS.guestQuietMs], [500, 150, 60_000]);
  const keep = { rooms: SPORTS.rooms, guestRooms: SPORTS.guestRooms };
  Object.assign(SPORTS, { rooms: 5, guestRooms: 3 });
  const w = sports();
  try {
    const says = (pl) => w.of(pl, "say").map((m) => m.text);
    const g = [];
    for (let i = 0; i < 3; i++) {
      g.push(await w.join(0));
      w.send(g[i], { op: "solo", sport: "hoops", level: "rookie" });
      assert.equal(w.room(g[i]).phase, "live", "a guest's practice game");
    }
    // the guests' share is full and every game is in play: a fourth guest waits, told why
    const late = await w.join(0);
    w.send(late, { op: "solo", sport: "hoops" });
    assert.match(says(late).at(-1), /practice stadiums are full.*sign up \(free\)/);
    assert.equal(w.sp.rooms.size, 3);
    // Send IDs are not in that share
    const a = await w.join(7), b = await w.join(8), c = await w.join(9);
    w.send(a, { op: "new", sport: "tennis", size: 1 });
    w.send(b, { op: "solo", sport: "hoops" });
    assert.equal(w.sp.rooms.size, 5);
    // every stadium is taken: a Send ID's party takes the place of the quietest guest game
    w.send(g[0], { op: "in", x: 1, z: 0, k: 0 });
    w.send(c, { op: "new", sport: "tennis", size: 1 });
    assert.ok(w.room(c)?.code, "the Send ID's party opened");
    assert.equal(w.room(g[1]), null, "the quietest guest game made room");
    assert.match(says(g[1]).at(-1), /made room for a signed-in player/);
    assert.ok(w.room(g[0]) && w.room(g[2]));
    // a guest's own new game never needs a second stadium (their old one ends as it starts)
    w.send(g[0], { op: "solo", sport: "tennis" });
    assert.equal(w.room(g[0]).sport, "tennis");
    // a minute on, one guest still playing: a new guest game takes the place of the one gone quiet
    c.ws.sent.length = 0;
    w.send(c, { op: "leave" });
    w.send(late, { op: "solo", sport: "hoops" }); // (two guest games now: it fits)
    assert.equal(w.room(late).phase, "live");
    w.clock.advance(61_000);
    w.send(g[0], { op: "in", x: 1, z: 0, k: 0 });
    w.send(late, { op: "in", x: 1, z: 0, k: 0 });
    const fresh = await w.join(0);
    w.send(fresh, { op: "solo", sport: "hoops" });
    assert.equal(w.room(fresh)?.phase, "live");
    assert.equal(w.room(g[2]), null);
    assert.match(says(g[2]).at(-1), /sat quiet while the stadiums were full/);
    assert.ok(w.room(g[0]) && w.room(late), "a game in play is never closed for another guest's");
    assert.ok(w.room(a) && w.room(b), "no Send ID's game was touched");
  } finally {
    Object.assign(SPORTS, keep);
    w.done();
  }
});

test("sports rooms: wrong codes are counted: after ten in ten minutes a page is told to wait (a right code too), its own party and a kept place still open, and the count ends", async () => {
  const w = sports({ golfCodes: ["GOLFER"] });
  try {
    const says = (pl) => w.of(pl, "say").map((m) => m.text);
    const host = await w.join(7), friend = await w.join(8), guesser = await w.join(0), other = await w.join(0);
    w.send(host, { op: "new", sport: "tennis", size: 1 });
    const code = w.room(host).code;
    const wrong = (i) => "QZQZ" + "ABCDEFGHJKLMNPQRSTUVWXYZ"[i % 24] + "ABCDEFGHJKLMNPQRSTUVWXYZ"[(i * 7) % 24];
    for (let i = 0; i < 9; i++) {
      w.send(guesser, { op: "join", code: wrong(i) });
      assert.match(says(guesser).at(-1), /^No party has the code/, `miss ${i + 1}`);
    }
    w.send(guesser, { op: "join", code: "GOLFER" }); // another game's code is a miss too (it says the code exists)
    assert.equal(w.of(guesser, "elsewhere").length, 1);
    // the eleventh: told to wait, and told nothing about the code, wrong or right
    w.send(guesser, { op: "join", code: wrong(11) });
    assert.match(says(guesser).at(-1), /^Too many wrong codes: wait a few minutes/);
    w.send(guesser, { op: "join", code });
    assert.match(says(guesser).at(-1), /^Too many wrong codes/);
    assert.equal(w.room(guesser), undefined, "even the right code opens nothing now");
    w.send(guesser, { op: "join", code: "GOLFER" });
    assert.equal(w.of(guesser, "elsewhere").length, 1, "nor says another game has it");
    // nobody else is slowed: another page joins with the right code; the host's own party is theirs as before
    w.send(friend, { op: "join", code });
    assert.equal(w.room(friend).code, code);
    w.send(other, { op: "join", code: wrong(3) });
    assert.match(says(other).at(-1), /^No party has the code/);
    w.send(guesser, { op: "solo", sport: "hoops" });
    assert.equal(w.room(guesser).phase, "live", "a blocked page still plays its own game");
    // ten minutes on, the count has ended
    w.clock.advance(10 * 60_000 + 1000);
    w.sp.tick();
    w.send(guesser, { op: "join", code: wrong(5) });
    assert.match(says(guesser).at(-1), /^No party has the code/);
    assert.deepEqual([CODE_MISSES.perSocket, CODE_MISSES.perAddress, CODE_MISSES.windowMs], [10, 40, 600_000]);
  } finally {
    w.done();
  }
});

test("wrong party codes per address: forty in ten minutes across a guest's sockets, then every guest socket of that address waits; another address, and any Send ID, is untouched", () => {
  let now = Date.UTC(2026, 11, 8, 12);
  const m = createCodeMisses({ clock: () => now });
  for (let s = 0; s < 4; s++) for (let i = 0; i < 10; i++) m.miss(`sports:${s}`, "ip:home");
  assert.equal(m.allowed("sports:9", "ip:home"), false, "a fifth socket at that address, with no miss of its own");
  assert.equal(m.allowed("sports:9", "ip:elsewhere"), true);
  assert.equal(m.allowed("sports:0", "ip:elsewhere"), false, "a socket's own ten follow it");
  assert.equal(m.allowed(null, "ip:home"), false, "a guest with no socket (Send Golf's route) is counted by address");
  // who a page counts as: a Send ID by itself (never its address, so a school's players can't use up each other's tries)
  assert.deepEqual(missKeys({ account: 7, missKey: "sports:3", ip: "ip:home" }), ["a7", null]);
  assert.deepEqual(missKeys({ account: 0, missKey: "sports:3", ip: "ip:home" }), ["sports:3", "ip:home"]);
  assert.equal(m.allowed(...missKeys({ account: 7, missKey: "sports:0", ip: "ip:home" })), true, "a Send ID at that address still joins");
  now += 10 * 60_000 + 1;
  assert.equal(m.allowed("sports:9", "ip:home"), true);
  assert.equal(m.allowed("sports:0", "ip:home"), true);
});

test("sports sockets: a flood is cut off before a frame is read: past the bucket frames are dropped, and the socket closes at thirty of them", async () => {
  const clock = clockAt(), st = store(clock);
  const sp = createSports({ db: st.db, clock });
  try {
    const ws = fakeSocket();
    const pl = await sp.connect(ws, {}, async () => null);
    let parsed = 0;
    const frame = { toString: () => (parsed++, JSON.stringify({ op: "in", x: 0, z: 0, k: 0 })) }; // (counts every time one is read)
    // a minute of a stalled link's inputs arriving at once is all read (30 a second for 60 s)
    for (let i = 0; i < FRAMES.sports.burst; i++) ws.emit("message", frame);
    assert.equal(parsed, FRAMES.sports.burst);
    assert.equal(ws.closed, null);
    // past it: dropped unread, and thirty of those close the socket
    for (let i = 0; i < FRAMES.bad - 1; i++) ws.emit("message", frame);
    assert.equal(parsed, FRAMES.sports.burst, "none of them was parsed");
    assert.equal(ws.closed, null);
    ws.emit("message", frame);
    assert.equal(ws.closed?.code, 1008);
    assert.ok(pl.closed);
    // ordinary play never meets it: 30 inputs a second for five minutes
    const ws2 = fakeSocket();
    await sp.connect(ws2, {}, async () => null);
    for (let i = 0; i < 30 * 300; i++) {
      clock.advance(1000 / 30);
      ws2.emit("message", frame);
    }
    assert.equal(ws2.closed, null);
    assert.deepEqual(FRAMES, { bad: 30, world: { perSec: 60, burst: 960 }, sports: { perSec: 120, burst: 1800 }, racing: { perSec: 60, burst: 600 }, skiing: { perSec: 60, burst: 600 }, surfing: { perSec: 60, burst: 600 }, climbing: { perSec: 60, burst: 600 }, colosseum: { perSec: 30, burst: 240 }, royale: { perSec: 120, burst: 1800 }, skate: { perSec: 60, burst: 600 }, tournaments: { perSec: 30, burst: 240 } });
  } finally {
    st.close();
  }
});

test("sports rooms: the host locks the party ({ op: \"lock\", on }): nobody new gets in by its code, one of its own comes back to their place, and the lock passes with the host", async () => {
  const w = sports();
  try {
    const says = (pl) => w.of(pl, "say").map((m) => m.text);
    // (a page whose socket can drop: connect() hears "close")
    const page = async (account) => {
      const h = {};
      const ws = { sent: [], send(x) { this.sent.push(JSON.parse(x)); }, on: (ev, fn) => (h[ev] = fn), ping() {}, drop: () => h.close?.() };
      return w.sp.connect(ws, {}, async () => ({ account, name: `@p${account}` }));
    };
    const host = await w.join(7), friend = await page(8), late = await w.join(9), guest = await w.join(0);
    w.send(host, { op: "new", sport: "soccer", size: 3 });
    const code = w.room(host).code;
    assert.equal(w.room(host).locked, false, "the room's state says whether it is locked");
    w.send(friend, { op: "join", code });
    // only the host locks
    w.send(friend, { op: "lock", on: true });
    assert.match(says(friend).at(-1), /host locks and unlocks/);
    assert.equal(w.room(host).locked, false);
    w.send(host, { op: "lock", on: true });
    assert.equal(w.room(host).locked, true);
    assert.equal(w.room(friend).locked, true, "everyone in the room sees it");
    // nobody new: a Send ID, a guest, with the code in any case
    w.send(late, { op: "join", code });
    assert.equal(says(late).at(-1), "This party is locked. Ask the host to unlock it.");
    assert.equal(w.room(late), undefined);
    w.send(guest, { op: "join", code: code.toLowerCase() });
    assert.equal(says(guest).at(-1), PARTY_LOCKED);
    assert.equal(w.room(host).members.length, 2);
    assert.equal(w.sp.has(code), true);
    // one of its own, whose page dropped, comes back to their place inside the away time
    friend.ws.drop();
    assert.equal(w.room(host).members.find((m) => m.name === "@p8").away, true);
    const friend2 = await w.join(8);
    w.send(friend2, { op: "join", code });
    assert.equal(w.room(friend2).code, code, "back in, locked or not");
    assert.equal(w.room(host).members.find((m) => m.name === "@p8").away, false);
    // the host leaves: the party is the next member's, and so is the lock
    w.send(host, { op: "leave" });
    assert.equal(w.room(friend2).host, friend2.id);
    assert.equal(w.room(friend2).locked, true, "still locked");
    w.send(late, { op: "join", code });
    assert.equal(says(late).at(-1), PARTY_LOCKED);
    w.send(friend2, { op: "lock", on: false });
    assert.equal(w.room(friend2).locked, false);
    w.send(late, { op: "join", code });
    assert.equal(w.room(late).code, code, "unlocked: in");
    // anything but `on: true` unlocks (a page can't lock by accident with a string)
    w.send(friend2, { op: "lock", on: "yes" });
    assert.equal(w.room(friend2).locked, false);
  } finally {
    w.done();
  }
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["sportsGuests"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
