// Games outlive a dropped connection and the server's own restart (meta/keep.mjs): a seat is its player's till the game is
// over, a game with nobody there waits, and the next server takes every room up again where it stood. Send Sports (every
// sport), Send Racing and Send Skiing (every kind of ride); the Colosseum's are in colosseum.test.mjs, golf's in golf.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KEEP, createShelf, plain, shiftTimes } from "../keep.mjs";
import { PLAYABLE, SPORTS, createSports } from "../sports.mjs";
import { RACING, createRacing } from "../racing.mjs";
import { SKIING, createSkiing } from "../skiing.mjs";
import { createStakes } from "../stakes.mjs";
import { myGame } from "../mygame.mjs";
import { COURSES as SLOPES } from "../../public/js/skiing/courses.js";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

/** A game's server over one save: `up()` starts it (again: the restart), pages come and go. */
function world(make, opts = {}) {
  const clock = clockAt(), st = store(clock);
  const w = { clock, st, g: null };
  w.up = () => ((w.g = make({ db: st.db, clock, ...opts })), w.g.load(), w.g);
  w.page = async (account = 0, url = "/") => {
    const ws = fakeSocket(), pl = await w.g.connect(ws, { url }, async () => (account ? { account, name: `@p${account}` } : null));
    const g = w.g, p = { pl, ws, sent: ws.sent };
    p.op = (m) => (clock.advance(400), g.onMsg(pl, m));
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.drop = () => ws.emit("close");
    return p;
  };
  w.wait = (ms, step = 1000 / 30) => {
    for (let k = 0; k < ms; k += step) clock.advance(step), w.g.driveAll?.(), w.g.tick();
  };
  return w;
}
const game = (w) => [...w.g.rooms.values()][0];

test("keep: a copy for the save has no functions, sockets or rooms in it, and what was shared stays shared", () => {
  const seat = { id: 1, pl: { ws: {} } }, race = { racers: new Map([[1, { seat, at: 1.7e12, f() {} }]]), seats: new Map([[1, seat]]), K: { big: 1 } };
  const c = plain(race, new Set(["pl", "K"]));
  assert.equal(c.K, undefined);
  assert.equal(c.racers.get(1).f, undefined);
  assert.equal(c.racers.get(1).seat, c.seats.get(1), "the racer's seat is the party's");
  assert.equal(c.seats.get(1).pl, undefined);
  // a game that stood still has lost no time; metres, laps and seeds are not times
  shiftTimes(c, 5000, new Set(["seat"]));
  assert.equal(c.racers.get(1).at, 1.7e12 + 5000);
  assert.deepEqual(shiftTimes({ z: 1400.5, seed: 4e9, t0: 1.7e12, list: [1.7e12, 3] }, 10), { z: 1400.5, seed: 4e9, t0: 1.7e12 + 10, list: [1.7e12 + 10, 3] });
});

test("keep: a room is read once, and one too old is let go", () => {
  const clock = clockAt(), st = store(clock);
  try {
    const a = createShelf({ db: st.db, game: "x", clock });
    a.save([{ code: "AAAAAA", state: { m: new Map([[1, 2]]) } }]);
    assert.deepEqual(createShelf({ db: st.db, game: "y", clock }).load(), []);
    assert.equal(createShelf({ db: st.db, game: "x", clock }).load()[0].state.m.get(1), 2);
    assert.deepEqual(createShelf({ db: st.db, game: "x", clock }).load(), []);
    a.save([{ code: "AAAAAA", state: {} }]);
    clock.advance(KEEP.oldMs + 1);
    assert.deepEqual(createShelf({ db: st.db, game: "x", clock }).load(), []);
  } finally {
    st.close();
  }
});

for (const sport of PLAYABLE)
  test(`keep: ${sport}: a practice match waits for its player, a restart too, and it plays on where it stood`, async () => {
    const w = world(createSports);
    try {
      w.up();
      const a = await w.page(0, `/api/rh/sports?sport=${sport}`);
      a.op({ op: "solo", sport, size: 2 });
      const code = a.last("seat").code, { token } = a.last("seat"), id = a.last("room").you;
      w.wait(25_000);
      const S = game(w).match.S, t0 = S.t;
      a.drop();
      w.wait(60_000, 1000);
      assert.equal(S.t, t0, "nobody there: it stands still");
      // the restart: the next server has it, still waiting
      w.g.save();
      w.up();
      const R = game(w);
      assert.equal(R.code, code);
      assert.equal(R.match.S.t, t0);
      assert.deepEqual([...R.match.S.score ?? []], [...S.score ?? []]);
      w.wait(3000, 1000);
      assert.equal(R.match.S.t, t0);
      // a wrong token is nobody; the page's own is its player, with the same id, so the match knows them
      const x = await w.page(0);
      x.op({ op: "join", code, token: "nope", back: true });
      assert.equal(x.last("gone").code, code);
      const b = await w.page(0, `/api/rh/sports?sport=${sport}`);
      b.op({ op: "join", code, token, back: true });
      const room = b.last("room");
      assert.equal(room.you, id);
      assert.equal(room.room.phase, "live");
      assert.ok(room.room.live.roster.some((r) => r.id === id && r.human));
      assert.ok(b.last("snap"), "the field as it stands, at once");
      w.wait(200);
      assert.ok(b.last("room").room.hold.ms > 0, "a count first");
      assert.equal(R.match.S.t, t0);
      w.wait(KEEP.countMs + 2000);
      assert.ok(R.match.S.t > t0 + 1, "and it plays on");
      assert.equal(R.match.S.humans.length, 1);
      assert.equal(R.match.S.humans[0].key, String(id));
      // keys still reach the match, and it can be played out for a while
      for (let k = 0; k < 40; k++) b.op({ op: "in", x: Math.sin(k), z: Math.cos(k), k: k % 3 ? 1 : 2 }), w.wait(300);
      // away for good: called off after the wait
      b.drop();
      w.wait(KEEP.pauseMs + 3000, 1000);
      assert.equal(w.g.rooms.size, 0);
    } finally {
      w.st.close();
    }
  });

for (const sport of PLAYABLE)
  test(`keep: ${sport}: in a party's match an NPC plays a dropped player's place till they're back, in and out, to a clean end`, async () => {
    const w = world(createSports);
    try {
      w.up();
      const a = await w.page(7), b = await w.page(8), g = await w.page(0);
      a.op({ op: "new", sport, size: 2 });
      const { code } = a.last("seat");
      b.op({ op: "join", code });
      g.op({ op: "join", code });
      for (const p of [a, b, g]) p.op({ op: "ready", ready: true });
      const R = game(w);
      assert.equal(R.phase, "live");
      let ga = g, gb = b;
      const keys = R.match.S.humans.map((h) => h.key);
      for (let round = 0; round < 5 && R.match; round++) {
        w.wait(7000);
        const { token } = ga.last("seat");
        ga.drop();
        gb.drop();
        w.wait(6000);
        if (!R.match) break;
        assert.equal(R.match.S.humans.length, 1);
        assert.equal(R.match.roster.filter((r) => r.away).length, 2, "marked away, the place still theirs");
        assert.equal(a.last("room").room.hold, undefined, "the others play on");
        // the Send ID from a page of another sport is left be; from this one's, straight back
        const other = await w.page(8, "/api/rh/sports?sport=nothing");
        assert.equal(other.last("room"), undefined);
        gb = await w.page(8, `/api/rh/sports?sport=${sport}`);
        ga = await w.page(0);
        ga.op({ op: "join", code, token, back: true });
        assert.deepEqual(R.match.S.humans.map((h) => h.key), keys, "everyone playing their own again, in the same order");
        const at = R.match.S.humans.map((h) => h.ath);
        assert.equal(new Set(at).size, at.length, "two people never have one athlete");
      }
      // only Leave gives the place up
      if (R.match) {
        gb.op({ op: "leave" });
        assert.equal(R.match.S.humans.length, 2);
        assert.equal(R.members.length, 2);
      }
    } finally {
      w.st.close();
    }
  });

test("keep: a Send ID who starts another game lets the one it dropped out of go", async () => {
  const w = world(createSports);
  try {
    w.up();
    const a = await w.page(7, "/api/rh/sports?sport=soccer");
    a.op({ op: "solo", sport: "soccer", size: 3 });
    a.drop();
    const b = await w.page(7, "/api/rh/sports?sport=hoops");
    assert.equal(b.last("room"), undefined, "the basketball page doesn't take the soccer match over");
    assert.deepEqual(w.g.seatOf(7), { code: a.last("seat").code, sport: "soccer", live: true, away: true });
    b.op({ op: "solo", sport: "hoops", size: 3 });
    assert.deepEqual([...w.g.rooms.values()].map((R) => R.sport), ["hoops"]);
  } finally {
    w.st.close();
  }
});

test("keep: a staked match's pot is held over a restart (the sweep leaves it), and its players are the same", async () => {
  const cancelled = [], power = { ok: () => true, cancel: async (pot) => cancelled.push(pot), lock: async () => ({ ok: true }), settle: async () => {} };
  const clock = clockAt(), st = store(clock);
  try {
    const one = createStakes({ db: st.db, clock, power });
    const T = one.table({ code: "ABCDEF", game: "soccer" });
    T.keep();
    st.db.prepare("INSERT INTO power_pots (pot, code, game, amount, opened) VALUES ('p1', 'ABCDEF', 'soccer', 50, ?)").run(clock());
    const kept = { st: { kind: "power", amount: "50" }, playing: { pot: "p1", kind: "power", amount: "50", stakers: [{ account: 7, name: "a" }, { account: 8, name: "b" }], at: clock() }, inn: [] };
    const two = createStakes({ db: st.db, clock, power });
    const T2 = two.table({ code: "ABCDEF", game: "soccer", kept });
    assert.deepEqual(T2.held(), ["p1"]);
    assert.deepEqual(T2.keep().playing, kept.playing);
    assert.equal(T2.finish([7]).winners[0], 7);
  } finally {
    st.close();
  }
});

/** A race of `game` on `course`, its people and NPCs away under way. */
async function raceOn(w, course, C) {
  const a = await w.page(1), b = await w.page(0);
  a.op({ op: "new", course, npcs: 3 });
  const { code } = a.last("seat");
  b.op({ op: "join", code });
  a.op({ op: "ready", ready: true });
  b.op({ op: "ready", ready: true });
  w.wait((C.placeMs ?? 0) + (C.introMs ?? 0) + C.countMs + 9000, 50);
  return { a, b, code };
}
const KINDS = [...new Map(SLOPES.map((c) => [[c.sled, c.motor, c.rink, c.curl, c.event].map(String).join(), c.id])).values()];
for (const [name, make, C, courses] of [["racing", createRacing, RACING, ["jungle"]], ["skiing", createSkiing, SKIING, KINDS]])
  for (const course of courses)
    test(`keep: ${name} (${course}): nobody there, the race's clock stands still; a restart takes it up; it goes on as if no time had passed`, async () => {
      const w = world(make);
      try {
        w.up();
        const { a, b, code } = await raceOn(w, course, C);
        let R = game(w);
        assert.equal(R.phase, "race");
        const seatB = b.last("seat"), ran = w.clock() - R.race.goAt;
        // one gone: the race goes on, and the seat is kept past the waiting room's minute
        b.drop();
        w.wait(C.awayMs + 2000, 50);
        if (R.phase !== "race") return; // (a short event over by then)
        assert.ok(R.seats.has(seatB.seat));
        assert.equal(R.race.racers.get(seatB.seat).result, null);
        a.drop();
        const at = w.clock() - R.race.goAt, where = JSON.stringify(R.race.npcs.map((x) => [x.c?.x ?? x.ride.s.x, x.c?.z ?? x.ride.s.z]));
        w.wait(120_000, 500);
        assert.equal(JSON.stringify(R.race.npcs.map((x) => [x.c?.x ?? x.ride.s.x, x.c?.z ?? x.ride.s.z])), where, "the NPCs wait too");
        w.g.save();
        w.up();
        R = game(w);
        assert.equal(JSON.stringify(R.race.npcs.map((x) => [x.c?.x ?? x.ride.s.x, x.c?.z ?? x.ride.s.z])), where, "taken up where they stood");
        // both back: the guest with the token, the Send ID by who they are
        const a2 = await w.page(1), b2 = await w.page(0);
        a2.op({ op: "join", code, back: true });
        b2.op({ op: "join", code, seat: seatB.seat, token: seatB.token, back: true });
        assert.equal(b2.last("seat").seat, seatB.seat);
        assert.ok(a2.last("room").room.hold, "a count first");
        w.wait(KEEP.countMs + 400, 50);
        assert.equal(R.heldAt, null);
        const now = w.clock() - R.race.goAt;
        assert.ok(now >= at && now - at < 2500, `the race's clock went on from ${at} at ${now}`);
        assert.ok(at > ran);
        w.wait(4000, 50);
        assert.equal(R.race?.racers.size ?? 2, 2);
        if (R.phase === "race" && R.race.npcs.some((x) => !x.result) && !R.race.K.curl) assert.notEqual(JSON.stringify(R.race.npcs.map((x) => [x.c?.x ?? x.ride.s.x, x.c?.z ?? x.ride.s.z])), where, "the NPCs race on");
        // a seat that isn't there any more says so
        const c = await w.page(0);
        c.op({ op: "join", code: "ZZZZZZ", seat: 1, token: "x", back: true });
        assert.equal(c.last("gone").code, "ZZZZZZ");
        // and nobody back at all: called off after the wait
        a2.drop();
        b2.drop();
        w.wait(KEEP.pauseMs + C.maxMs + C.overMs + C.emptyMs + 10_000, 1000);
        assert.equal(w.g.rooms.size, 0);
      } finally {
        w.st.close();
      }
    });

test("keep: the Rejoin bar finds a game that's on without you: a guest's by its token, a Send ID's by who they are, nobody else's", async () => {
  const w = world(createSports);
  try {
    w.up();
    const a = await w.page(7), g = await w.page(0);
    a.op({ op: "solo", sport: "hoops", size: 3 });
    g.op({ op: "solo", sport: "soccer", size: 3 });
    const m = { sports: w.g }, seat = g.last("seat"), mine = { game: "soccer", code: seat.code, token: seat.token };
    assert.equal(myGame(m, 0, [mine]).game, null, "you're in it: no bar on another tab");
    a.drop();
    g.drop();
    assert.deepEqual(myGame(m, 0, [mine]), { game: { code: seat.code, game: "soccer", name: "soccer match", emoji: "⚽", href: `/soccer?party=${seat.code}` }, over: [] });
    assert.equal(myGame(m, 7).game.href, `/basketball?party=${a.last("seat").code}`);
    assert.equal(myGame(m, 8).game, null);
    assert.deepEqual(myGame(m, 0, [{ ...mine, token: "guess" }]), { game: null, over: [seat.code] });
    assert.deepEqual(myGame(m, 0, "nonsense"), { game: null, over: [] });
  } finally {
    w.st.close();
  }
});

// --- one room never takes the rest with it, and a save from an older build still plays --------------------------------
const PARTY = {
  sports: { make: createSports, url: "/api/rh/sports?sport=soccer", solo: (p) => p.op({ op: "solo", sport: "soccer", size: 2 }), bad: (R) => (R.match.S = null), strip: (R) => [R.match.S, R.match.S.ath[0]] },
  racing: { make: createRacing, url: "/api/rh/racing", solo: (p) => (p.op({ op: "new", npcs: 3 }), p.op({ op: "ready", ready: true })), bad: (R) => (R.race.npcs = null), strip: (R) => [R.race, [...R.race.racers.values()][0], R.race.npcs[0]] },
  skiing: { make: createSkiing, url: "/api/rh/skiing", solo: (p) => (p.op({ op: "new", npcs: 3 }), p.op({ op: "ready", ready: true })), bad: (R) => (R.race.npcs = null), strip: (R) => [R.race, [...R.race.racers.values()][0], R.race.npcs[0]] },
};
for (const [name, G] of Object.entries(PARTY))
  test(`keep: ${name}: a game that breaks ends alone (live, or taken up again); one saved by a build that knew less plays on`, async () => {
    const logs = [], w = world(G.make, { log: (x) => logs.push(x) });
    try {
      w.up();
      const ps = [];
      for (let k = 0; k < 3; k++) {
        const p = await w.page(0, G.url);
        G.solo(p);
        ps.push(p);
      }
      w.wait(20_000); // (past Go)
      const codes = ps.map((p) => p.last("seat").code);
      assert.equal(new Set(codes).size, 3);
      // one breaks while it's on: told, out of it; the others never notice
      G.bad(w.g.rooms.get(codes[0]));
      w.wait(200);
      assert.deepEqual([...w.g.rooms.keys()].sort(), codes.slice(1).sort());
      assert.equal(ps[0].last("room").room, null);
      assert.match(ps[0].last("say").text, /broke/);
      assert.ok(logs.some((l) => l.includes(`party ${codes[0]} ended`)));
      // a restart with one row nothing can read, and one with fields this build has since added missing from it
      const R = w.g.rooms.get(codes[2]), gone = [];
      for (const o of G.strip(R)) {
        const k = Object.keys(o).find((x) => typeof o[x] === "number" && o[x] === 0) ?? null;
        if (k) gone.push(k), delete o[k];
      }
      assert.ok(gone.length, "something to fill in");
      G.bad(w.g.rooms.get(codes[1]));
      w.g.save();
      w.up();
      assert.deepEqual([...w.g.rooms.keys()], [codes[2]]);
      const a = await w.page(0, G.url);
      a.op({ op: "join", code: codes[2], token: ps[2].last("seat").token });
      w.wait(KEEP.waitMs + KEEP.countMs + 3000);
      assert.ok(w.g.rooms.has(codes[2]), logs.at(-1));
      assert.equal(a.last("room").room.code, codes[2]);
      for (const [k, o] of G.strip(w.g.rooms.get(codes[2])).entries()) if (gone[k]) assert.notEqual(o[gone[k]], undefined, `${gone[k]} is there again`);
    } finally {
      w.st.close();
    }
  });
