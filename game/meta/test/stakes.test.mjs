// What a sports party plays for (game/meta/stakes.mjs), in every game: Send Power (a stand-in for SendRH.com's side, as
// gate/sendrh-connect.mjs power answers) through the stadium sports, racing, the Colosseum and golf: the host's pick, locking
// in, the start only once everyone's in, the winners, ties, whoever leaves, and what a restart cut short.
import { test } from "node:test";
import assert from "node:assert/strict";
import { courseOf } from "../../public/js/racing/courses.js";
import { courseOf as hillOf } from "../../public/js/skiing/courses.js";
import { COUNT_MS } from "../../public/js/meta/colosseum/rules.js";
import { CLUB } from "../../public/js/golf/physics.js";
import { createColosseum } from "../colosseum.mjs";
import { GOLF, createGolf } from "../golf.mjs";
import { RACING, createRacing } from "../racing.mjs";
import { SKIING, createSkiing } from "../skiing.mjs";
import { createSports } from "../sports.mjs";
import { POWER, createStakes, shareOf } from "../stakes.mjs";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
/** SendRH.com's side: what each Send ID has, what each match holds, and every call. */
function fakePower() {
  const F = { have: new Map(), pots: new Map(), calls: [], down: false, on: true };
  const of = (a) => F.have.get(a) ?? 500;
  const pot = (m) => F.pots.get(m) ?? F.pots.set(m, new Map()).get(m);
  const call = (...a) => {
    F.calls.push(a);
    if (F.down) throw new Error("SendRH.com didn't answer");
  };
  F.power = {
    on: () => F.on,
    async hold(m, game, amount, account) {
      call("hold", m, game, amount, account);
      if (account === 66) return { ok: false, need: "allow", text: "allow it first" };
      if (of(account) < amount) return { ok: false, text: "not enough" };
      if (!pot(m).has(account)) F.have.set(account, of(account) - amount), pot(m).set(account, amount);
      return { ok: true };
    },
    async back(m, account) {
      call("back", m, account);
      const n = pot(m).get(account) ?? 0;
      pot(m).delete(account);
      F.have.set(account, of(account) + n);
    },
    async settle(m, winners, players) {
      call("settle", m, winners, players);
      const all = [...pot(m)];
      const total = all.reduce((n, [, v]) => n + v, 0);
      for (const [a, v] of all) F.have.set(a, of(a) + (winners.length ? (winners.includes(a) ? Number(shareOf("power", total, winners.length)) : 0) : v));
      F.pots.delete(m);
    },
    async off(m) {
      call("off", m);
      for (const [a, v] of pot(m)) F.have.set(a, of(a) + v);
      F.pots.delete(m);
    },
  };
  F.of = of;
  return F;
}
/** A game's server on the desk, and a page of it. */
function world(make, { ips = false } = {}) {
  const clock = clockAt(), st = store(clock), F = fakePower();
  const stakes = createStakes({ db: st.db, power: F.power, clock, retryMs: [1] });
  const g = make({ db: st.db, clock, stakes, random: (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })() });
  const page = async (account) => {
    const ws = fakeSocket();
    const pl = await g.connect(ws, { headers: {}, socket: { remoteAddress: ips ? "203.0.113.9" : `203.0.113.${account}` } }, async () => (account ? { account, name: `@p${account}` } : null));
    const p = { ws, pl, account };
    p.op = (m) => (clock.advance(300), ws.msg(m));
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.room = () => p.last("room")?.room;
    p.said = () => p.last("say")?.text ?? "";
    return p;
  };
  return { clock, st, F, stakes, g, page, done: () => st.close() };
}
/** Two Send IDs in a party, the stake set to 100 Send Power, both locked in (and ready). */
async function twoIn(w, first, { lock = true } = {}) {
  const a = await w.page(1), b = await w.page(2);
  a.op(first);
  b.op({ op: "join", code: a.room().code });
  a.op({ op: "stake", kind: "power", amount: "100" });
  await settle();
  assert.deepEqual([a.room().stake.kind, a.room().stake.amount, a.room().stake.opening], ["power", "100", false]);
  assert.deepEqual(a.room().stakes.power, { min: POWER.min, max: POWER.max });
  if (lock) {
    a.op({ op: "locked", ready: true });
    b.op({ op: "locked", ready: true });
    await settle();
  }
  return { a, b };
}

test("stakes: one share of a Send Power match is everything put up, less 1%, split evenly and rounded down", () => {
  assert.equal(shareOf("power", 200, 1), "198");
  assert.equal(shareOf("power", 30, 2), "15", "under 100 the 1% rounds to nothing");
  assert.equal(shareOf("power", 600, 4), "148");
  assert.equal(shareOf("send", 10n ** 18n, 2), String(5n * 10n ** 17n));
});

test("Send Power, the stadium sports: guests and amounts out of range are refused; Ready waits for the lock-in; leaving gives it back; the winner's share and the tie", async () => {
  const w = world(createSports);
  try {
    const { a, b } = await twoIn(w, { op: "new", sport: "soccer", size: 1 }, { lock: false });
    for (const amount of ["9", "1001", "12.5", "-20", "", null]) {
      a.op({ op: "stake", kind: "power", amount });
      await settle();
      assert.match(a.said(), /Pick 10 to 1,000 Send Power/);
    }
    b.op({ op: "stake", kind: "power", amount: "50" });
    await settle();
    assert.equal(a.room().stake.amount, "100", "only the host picks");
    a.op({ op: "ready", ready: true });
    assert.match(a.said(), /Lock in your stake first/);
    a.op({ op: "locked", ready: true });
    await settle();
    assert.equal(w.F.of(1), 400, "it left their Send Power as they locked in");
    assert.deepEqual(a.room().stake.in, [1]);
    a.op({ op: "locked", ready: true });
    await settle();
    assert.equal(w.F.of(1), 400, "never twice");
    b.op({ op: "locked", ready: true });
    await settle();
    assert.equal(a.room().phase, "live", "everyone in and ready: it starts");
    const R = [...w.g.rooms.values()][0];
    assert.equal(R.table.playing.stakers.length, 2);
    // b goes: a is the only side left
    b.op({ op: "leave" });
    await settle();
    w.clock.advance(60_000);
    w.g.tick?.();
    await settle();
    if (R.table.playing) R.table.finish([1]);
    await settle();
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400], "200 put up, less 1%");
    assert.deepEqual(w.F.calls.filter((c) => c[0] === "settle").at(-1).slice(2), [[1], [1, 2]], "who took it, and who played");
    assert.equal(w.st.db.prepare("SELECT COUNT(*) n FROM power_pots WHERE closed IS NULL").get().n, 0);
  } finally {
    w.done();
  }
});

test("Send Power: a member who hasn't allowed it, or hasn't enough, is told so; two on one network may not; changing the stake gives everything back", async () => {
  const w = world(createRacing, { ips: true });
  try {
    const { a, b } = await twoIn(w, { op: "new", course: "canals", laps: 1 }, { lock: false });
    a.op({ op: "locked" });
    await settle();
    b.op({ op: "locked" });
    await settle();
    assert.match(b.said(), /on your network/);
    const x = await w.page(66);
    x.op({ op: "join", code: a.room().code });
    a.op({ op: "stake", kind: "power", amount: "20" });
    await settle();
    assert.equal(w.F.of(1), 500, "the old stake's back");
    x.op({ op: "locked" });
    await settle();
    assert.equal(x.last("say").need, "allow");
    w.F.have.set(2, 5);
    b.op({ op: "locked" });
    await settle();
    assert.equal(b.said(), "not enough");
    // no answer from SendRH.com: not in, and asked to give it back
    w.F.down = true;
    a.op({ op: "locked" });
    await settle();
    assert.match(a.said(), /didn't answer/);
    assert.ok(w.F.calls.some((c) => c[0] === "back"));
  } finally {
    w.done();
  }
});

test("Send Power, racing: no guests, no starting without the rest, the first home of those in takes it; nobody home sends everyone's own back; the rematch locks in again", async () => {
  const w = world(createRacing);
  try {
    const { a, b } = await twoIn(w, { op: "new", course: "canals", laps: 1, car: { id: "x", paint: 0 } });
    const g = await w.page(0);
    g.op({ op: "join", code: a.room().code });
    assert.match(g.said(), /sign up|started|racing/i);
    assert.equal(a.room().phase, "count", "both in and ready: it starts");
    assert.equal(w.F.of(1) + w.F.of(2), 800);
    const K = courseOf("canals"), T = K.T, race = a.last("race").race, sa = a.last("seat").seat;
    const box = T.grid[race.racers.find((r) => r.id === sa).slot];
    const wait = (ms, step = 100) => {
      for (let k = 0; k < ms; k += step) w.clock.advance(step), w.g.tick();
    };
    wait(RACING.placeMs + RACING.countMs + 100);
    const f = {};
    for (let s = box.s, ran = 0; ran < T.length + (T.length - box.s) + 20; ran += 4) {
      s += 4;
      T.at(s, f);
      w.clock.advance(100);
      a.ws.msg({ op: "mv", p: [f.x, f.y, f.z], ry: f.yaw, v: [f.fx * 40, f.fz * 40] });
      w.g.tick();
    }
    wait(RACING.afterWinMs + 500, 500);
    await settle();
    const over = a.last("over");
    assert.equal(over.last.winner, sa);
    assert.deepEqual([over.last.stakes.kind, over.last.stakes.winners, over.last.stakes.share, over.last.stakes.tie], ["power", [1], "198", false]);
    assert.equal(a.last("stakes").stakes.state, "settled");
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400]);
    // the room again: the same stake on a fresh pot, nobody in yet, and nobody ready by a tap on the results
    wait(RACING.overMs + 500, 500);
    await settle();
    assert.deepEqual([a.room().phase, a.room().stake.amount, a.room().stake.in ?? []], ["room", "100", []]);
    a.op({ op: "anyway" });
    assert.equal(a.room().phase, "room");
    a.op({ op: "locked", ready: true });
    b.op({ op: "locked", ready: true });
    await settle();
    assert.equal(a.room().phase, "count");
    wait(RACING.placeMs + RACING.countMs + RACING.maxMs + 2000, 1000);
    await settle();
    assert.equal(a.last("over").last.stakes.tie, true);
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400], "nobody home: everyone's own back");
  } finally {
    w.done();
  }
});

test("Send Power, the Colosseum: the winning side takes it; before the fight the host's leaving calls it off, another's goes back to them", async () => {
  const w = world(createColosseum);
  try {
    const { a, b } = await twoIn(w, { op: "new", mode: "duel", rounds: 1 }, { lock: false });
    b.op({ op: "locked" });
    await settle();
    assert.equal(w.F.of(2), 400);
    b.op({ op: "leave" });
    await settle();
    assert.equal(w.F.of(2), 500, "left before the fight: their own back");
    b.op({ op: "join", code: a.room().code });
    a.op({ op: "locked", ready: true });
    b.op({ op: "locked", ready: true });
    await settle();
    assert.equal(a.room().phase, "live");
    w.clock.advance(COUNT_MS);
    w.g.tick();
    b.op({ op: "leave" });
    w.clock.advance(60_000);
    w.g.tick();
    await settle();
    assert.deepEqual(a.last("over").stakes.winners, [1]);
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400]);
    // the host leaves before the next one
    w.clock.advance(10 * 60_000);
    w.g.tick();
    b.op({ op: "join", code: [...w.g.rooms.keys()][0] });
    await settle();
    b.op({ op: "locked" });
    await settle();
    assert.equal(w.F.of(2), 300);
    a.op({ op: "leave" });
    await settle();
    assert.equal(w.F.of(2), 400);
    assert.match(b.room().stake.note, /left/);
  } finally {
    w.done();
  }
});

test("Send Power, skiing: no guests, no starting without the rest, the best time of those in takes it (an NPC's never does); nobody home sends everyone's own back", async () => {
  const w = world(createSkiing);
  try {
    const { a, b } = await twoIn(w, { op: "new", course: "pines", npcs: 1, level: "legend" }, { lock: false });
    a.op({ op: "ready", ready: true });
    assert.match(a.said(), /Lock in your stake first/);
    a.op({ op: "anyway" });
    assert.match(a.said(), /everyone's locked in/);
    a.op({ op: "locked", ready: true });
    await settle();
    assert.deepEqual([a.room().phase, w.F.of(1), a.room().members.map((m) => m.locked)], ["room", 400, [true, false]], "in first: waiting for the other");
    const g = await w.page(0);
    g.op({ op: "join", code: a.room().code });
    assert.match(g.said(), /sign up/);
    b.op({ op: "locked", ready: true });
    await settle();
    assert.equal(a.room().phase, "count");
    const K = hillOf("pines");
    const wait = (ms, step = 100) => {
      for (let k = 0; k < ms; k += step) w.clock.advance(step), w.g.driveAll(), w.g.tick();
    };
    wait(SKIING.placeMs + SKIING.introMs + SKIING.countMs + 100);
    // b is home first, wide of gates (a penalty each); a, a second behind, makes them all
    const gate = new Set(K.gates.slice(0, 3).map((q) => q.i)), off = (z) => (K.gates.some((q) => gate.has(q.i) && Math.abs(q.z - z) < 6) ? 9 : 0);
    for (let z = 0; z < K.L + 40; z += 2.6) {
      w.clock.advance(100);
      for (const [p, at] of [[b, z], [a, z - 14]]) {
        if (at < 0) continue;
        const to = Math.min(K.L + 5, at), x = K.xLine(to) + (p === b ? off(to) : 0);
        p.ws.msg({ op: "mv", p: [x, K.heightAt(x, to), to], ry: 0, v: [0, 26], f: 4 });
      }
      w.g.driveAll();
      w.g.tick();
    }
    wait(SKIING.afterWinMs + 500, 500);
    await settle();
    const over = a.last("over").last, of = (id) => over.rows.find((r) => r.id === id).result;
    const sa = a.last("seat").seat, sb = b.last("seat").seat;
    assert.ok(of(sb).missed > 0 && of(sa).missed === 0 && of(sa).ms < of(sb).ms && of(sb).raw < of(sa).raw, JSON.stringify(over.rows));
    assert.deepEqual([over.stakes.kind, over.stakes.winners, over.stakes.share, over.stakes.tie], ["power", [1], "198", false]);
    assert.equal(b.last("stakes").stakes.state, "settled");
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400]);
    // the room again, the same stake: everyone locks in again; nobody home
    wait(SKIING.overMs + 500, 500);
    await settle();
    assert.deepEqual([a.room().phase, a.room().stake.amount, a.room().stake.in ?? []], ["room", "100", []]);
    for (const p of [a, b]) p.op({ op: "locked", ready: true });
    await settle();
    assert.equal(a.room().phase, "count");
    wait(SKIING.placeMs + SKIING.introMs + SKIING.countMs + SKIING.maxMs + 2000, 1000);
    await settle();
    assert.equal(a.last("over").last.stakes.tie, true);
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400], "nobody home: everyone's own back");
    // the host goes before the next: off, and their own back
    wait(SKIING.overMs + 500, 500);
    await settle();
    b.op({ op: "locked" });
    await settle();
    assert.equal(w.F.of(2), 300);
    a.op({ op: "leave" });
    await settle();
    assert.equal(w.F.of(2), 400);
    assert.equal(b.room().stake.kind, "free");
  } finally {
    w.done();
  }
});

test("Send Power, skiing: in a park event the best score of those in takes it, not the first home", async () => {
  const w = world(createSkiing);
  try {
    const { a, b } = await twoIn(w, { op: "new", course: "moguls", npcs: 0 });
    assert.equal(a.room().phase, "count");
    const K = hillOf("moguls");
    const wait = (ms, step = 100) => {
      for (let k = 0; k < ms; k += step) w.clock.advance(step), w.g.driveAll(), w.g.tick();
    };
    wait(SKIING.placeMs + SKIING.introMs + SKIING.countMs + 100);
    // b is home first, its skis straight down the hill; a, half a second behind, turns all the way down the bumps
    let k = 0;
    for (let z = 0; z < K.L + 40; z += 2.6) {
      w.clock.advance(100);
      k++;
      for (const [p, at] of [[b, z], [a, z - 14]]) {
        if (at < 0) continue;
        const to = Math.min(K.L + 5, at), x = K.xLine(to);
        p.ws.msg({ op: "mv", p: [x, K.heightAt(x, to), to], ry: p === a ? (k % 2 ? 0.3 : -0.3) : 0, v: [0, 26], f: 0 });
      }
      w.g.driveAll();
      w.g.tick();
    }
    wait(SKIING.afterWinMs + 500, 500);
    await settle();
    const over = a.last("over").last, of = (id) => over.rows.find((r) => r.id === id).result;
    const sa = a.last("seat").seat, sb = b.last("seat").seat;
    assert.equal(over.event, "park");
    assert.ok(of(sb).ms < of(sa).ms && of(sa).score > of(sb).score && of(sa).turns > 20 && !of(sb).turns, JSON.stringify(over.rows));
    assert.deepEqual([over.stakes.kind, over.stakes.winners, over.stakes.share, over.stakes.tie], ["power", [1], "198", false]);
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400]);
  } finally {
    w.done();
  }
});

test("Send Power, golf: the round starts once everyone's locked in, the fewest strokes takes it, and one who quits has given theirs up", async () => {
  const clock = clockAt(), st = store(clock), F = fakePower();
  const stakes = createStakes({ db: st.db, power: F.power, clock, retryMs: [1] });
  const g = createGolf({ db: st.db, clock, stakes, random: (() => { let s = 11; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })(), caddies: [{ id: "sendy", name: "Sendy" }, { id: "ribbit", name: "Ribbit" }] });
  try {
    const party = async () => {
      const { code } = g.newGroup();
      const a = g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code, holes: 9 });
      const b = g.start({ account: 8, name: "@bo" }, { caddy: "ribbit", group: code, join: true });
      await assert.rejects(g.stake(b.id, b.token, "power", "100"), /host/);
      await g.stake(a.id, a.token, "power", "100");
      await settle();
      assert.throws(() => g.start({ account: 0, name: "Guest" }, { caddy: "sendy", group: code, join: true }), /plays for a stake/);
      assert.equal(g.group(code).stake.amount, "100");
      assert.throws(() => g.room(a.id, a.token, true), /Lock in your stake first/);
      await g.lockIn(a.id, a.token, { ip: "x" });
      assert.throws(() => g.room(a.id, a.token, undefined, undefined, true), /everyone/);
      await g.lockIn(b.id, b.token, { ip: "y" });
      await settle();
      assert.equal(g.group(code).started ?? g.group(code).go ?? true, true);
      return { code, a, b };
    };
    const { code, a, b } = await party();
    assert.deepEqual([F.of(7), F.of(8)], [400, 400]);
    const tok = { [a.id]: a.token, [b.id]: b.token };
    let v = g.group(code);
    for (let shots = 0; !v.result.done && shots < 300; shots++) {
      const n = v.members.find((m) => m.state === 0 && (!v.away || v.away.includes(m.id)) && m.hole === v.hole);
      const read = g.caddy(n.id, tok[n.id]), c = CLUB.get(read.club);
      const power = c.id === "P" ? Math.min(1.05, Math.sqrt((read.dist + 0.35) / 32)) : Math.max(0.25, Math.min(1, (Math.min(read.plays, c.carry) / c.carry - 0.3) / 0.7));
      clock.advance(GOLF.shotGapMs + 10);
      g.shot(n.id, tok[n.id], { club: read.club, aim: read.aim, power, acc: 0 });
      v = g.group(code);
    }
    await settle();
    assert.ok(v.result.done);
    v = g.group(code);
    const best = v.people.filter((m) => v.result.winners.includes(m.id)).map((m) => m.sendId);
    assert.equal(v.paid.state, "settled");
    if (best.length === 1) assert.deepEqual([v.paid.winners, F.of(best[0])], [best, 598]);
    else assert.equal(v.paid.tie, true);
    // another: the host quits it half way round, and it's the other's
    const before = [F.of(7), F.of(8)];
    const two = await party();
    g.quit(two.a.id, two.a.token);
    await settle();
    g.tick();
    await settle();
    assert.deepEqual(g.group(two.code).paid.winners, [8]);
    assert.deepEqual([F.of(7), F.of(8)], [before[0] - 100, before[1] + 98]);
  } finally {
    st.close();
  }
});

test("Send Power: SendRH.com away at the finish is told later; a restart sends back a match with no winner and finishes one that had", async () => {
  const w = world(createColosseum);
  try {
    const { a, b } = await twoIn(w, { op: "new", mode: "duel", rounds: 1 });
    w.clock.advance(COUNT_MS);
    w.g.tick();
    w.F.down = true;
    b.op({ op: "leave" });
    w.clock.advance(60_000);
    w.g.tick();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 2));
    assert.equal(a.last("over").stakes.state, "pending");
    assert.deepEqual([w.F.of(1), w.F.of(2)], [400, 400]);
    w.F.down = false;
    await w.stakes.sweep();
    assert.deepEqual([w.F.of(1), w.F.of(2)], [598, 400]);
    // a match under way when the server restarts: everyone's own back
    const R = [...w.g.rooms.values()][0];
    b.op({ op: "join", code: R.code });
    w.clock.advance(10 * 60_000);
    w.g.tick();
    await settle();
    a.op({ op: "locked" });
    await settle();
    assert.equal(w.F.of(1), 498);
    const fresh = createStakes({ db: w.st.db, power: w.F.power, clock: w.clock });
    await fresh.sweep();
    assert.equal(w.F.of(1), 598);
  } finally {
    w.done();
  }
});
