// Send Tournaments (game/meta/tournaments.mjs, public/js/tournaments/): three, five or ten of the launch pad's games one
// after another, with one table of points. The toss, the picks and the points; every game server plays one for it from
// the pass to the places (so a game added to the launch pad without that fails here); the last game's tie; who leaves,
// who's away; a restart in the middle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LENGTHS, PLAYERS_MAX, openingToss, pickerOf, pointsFor, standings, tiebreak } from "../../public/js/tournaments/rules.js";
import { LAUNCH_SPORTS, TOURNAMENT } from "../../public/js/meta/sendlings/launchplan.js";
import { GAMES as MENU_GAMES, UNIVERSE_OWN, WORLD_OWN } from "../../public/js/meta/menuworld.js";
import { resolve } from "../../public/js/routes.js";
import { TOURNAMENTS, createTournaments } from "../tournaments.mjs";
import { CUPGAME, NOT_YOURS, cupOf, cupOver, cupRank, cupSides } from "../cupgame.mjs";
import { createRacing } from "../racing.mjs";
import { createSkiing } from "../skiing.mjs";
import { createSurfing } from "../surfing.mjs";
import { createClimbing } from "../climbing.mjs";
import { createSports } from "../sports.mjs";
import { createColosseum } from "../colosseum.mjs";
import { createSkate } from "../skate.mjs";
import { createRoyale } from "../royale.mjs";
import { createGolf } from "../golf.mjs";
import { createArenaMatch } from "../arena-match.mjs";
import { mulberry } from "../../public/js/helpers.js";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

const flush = () => new Promise((r) => setImmediate(r));

/* ---------- the rules ---------- */
test("rules: a coin for two, called; dice for more, the highest first, ties rolled again; the pick goes round", () => {
  assert.deepEqual(LENGTHS.map((l) => l.games), [3, 5, 10]);
  const heads = openingToss([1, 2], { random: () => 0.1, call: "heads", caller: 2 });
  assert.equal(heads.kind, "coin");
  assert.equal(heads.order.length, 2);
  for (const call of ["heads", "tails"]) for (const r of [0.1, 0.9]) {
    const c = openingToss([1, 2], { random: () => r, call, caller: 2 });
    assert.equal(c.order[0], c.side === call ? 2 : 1, "whoever's right picks first");
  }
  const random = mulberry(9), first = {};
  for (let k = 0; k < 4000; k++) {
    const t = openingToss([1, 2, 3, 4], { random });
    assert.equal(new Set(t.order).size, 4);
    first[t.order[0]] = (first[t.order[0]] ?? 0) + 1;
  }
  for (const n of Object.values(first)) assert.ok(n > 850 && n < 1150, `fair: ${JSON.stringify(first)}`);
  const order = [3, 1, 2];
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => pickerOf(order, n, () => false)), [3, 1, 2, 3, 1]);
  assert.notEqual(pickerOf(order, 1, (id) => id === 1), 1, "one who left is passed over");
});

test("rules: the dice, two thousand times over at every size: everyone once, higher rolls first, level ones rolled again until they aren't", () => {
  const random = mulberry(7);
  const first = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((id) => [id, 0]));
  for (let i = 0; i < 2000; i++) for (let n = 3; n <= PLAYERS_MAX; n++) {
    const ids = Array.from({ length: n }, (_, k) => k + 1), t = openingToss(ids, { random });
    assert.deepEqual([...t.order].sort((a, b) => a - b), ids);
    assert.deepEqual(t.rolls.map((r) => r.id), t.order);
    for (let k = 1; k < n; k++) {
      const a = t.rolls[k - 1].rolls, b = t.rolls[k].rolls, at = a.findIndex((v, j) => v !== b[j]);
      assert.ok(at >= 0 && at < b.length && a[at] > b[at], `${a} before ${b}`);
    }
    if (n === 8) first[t.order[0]]++;
  }
  // (fair: 250 firsts each of 2,000, give or take)
  for (const [id, c] of Object.entries(first)) assert.ok(c > 180 && c < 320, `player ${id} first ${c} times`);
});

test("rules: one on one the winner's point; more by place; level on points, the wins decide; level at the top, one more game", () => {
  assert.deepEqual(pointsFor([{ id: 1, place: 1 }, { id: 2, place: 2 }]), { 1: 1, 2: 0 });
  assert.deepEqual(pointsFor([{ id: 1, place: 1 }, { id: 2, place: 1 }]), { 1: 0, 2: 0 }, "a draw is nobody's point");
  assert.deepEqual(pointsFor([{ id: 1, place: 2 }, { id: 2, place: 1 }, { id: 3, place: 3 }, { id: 4, place: null }]), { 1: 3, 2: 4, 3: 2, 4: 0 });
  const game = (a, b, c) => { const places = [[1, a], [2, b], [3, c]].map(([id, place]) => ({ id, place })); return { places, points: pointsFor(places) }; };
  const t = standings([1, 2, 3], [game(1, 2, 3), game(2, 1, 3)]);
  assert.deepEqual(t.map((r) => r.points).sort(), [2, 5, 5]);
  assert.deepEqual([...(tiebreak([1, 2, 3], [game(1, 2, 3), game(2, 1, 3)]) ?? [])].sort(), [1, 2]);
  assert.equal(tiebreak([1, 2, 3], [game(1, 2, 3)]), null);
});

test("a game's end as a tournament reads it: its own extra players left out, level ones level, the absent without a place", () => {
  const heard = [], cups = { over: (key, p) => heard.push([key, p]) };
  const R = { cup: cupOf({ key: "K:1", seats: [{ seat: 1, name: "a" }, { seat: 2, name: "b" }, { seat: 3, name: "c", npc: "ribbit" }, { seat: 4, name: "d" }] }, 0) };
  R.cup.who = { 70: 1, 71: 2 };
  cupOver(R, [{ npc: "a filler" }, { npc: "ribbit" }, { id: 70, place: 4 }, { id: 71, place: 4 }], cups);
  cupOver(R, [{ id: 70 }], cups);
  assert.equal(heard.length, 1, "said once");
  assert.deepEqual(heard[0][1], [{ seat: 1, place: 2 }, { seat: 2, place: 2 }, { seat: 3, place: 1 }, { seat: 4, place: null }]);
  assert.deepEqual(cupRank([{ n: 1, v: 5 }, { n: 2, v: 9 }, { n: 3, v: 9 }, { n: 4, v: 99, out: true }], (a, b) => b.v - a.v).map((r) => [r.n, r.place]), [[2, 1], [3, 1], [1, 3], [4, null]]);
  const sides = cupSides([{ seat: 1 }, { seat: 2, npc: "x" }, { seat: 3 }, { seat: 4, npc: "y" }], mulberry(3));
  assert.notEqual(sides.get(1), sides.get(3), "two people never on one side against computer players");
});

/* ---------- a tournament on fake pages ---------- */
/** One game server under test (or a stand-in that plays any game at once), a tournament server, and pages. */
function setup({ make = null, clock = clockAt(), st = store(clock), seed = 5, servers = null } = {}) {
  const random = mulberry(seed), logs = [];
  let T = null;
  const cups = { begun: (...a) => T.begun(...a), over: (...a) => T.over(...a) }, ctx = { db: st.db, clock, random, cups, log: (x) => logs.push(x) };
  const game = make ? make(ctx) : null;
  // the stand-in: `opened` its games as they were asked for; end(places) finishes the one that's on
  const opened = [], on = new Map();
  const standIn = { cup: { games: LAUNCH_SPORTS.map((g) => g.id), most: (g) => (g === "tennis" ? 4 : 8), open: (o) => { const code = `ZZZZ${String.fromCharCode(65 + Math.floor(opened.length / 26), 65 + (opened.length % 26))}`; opened.push({ ...o, code }); on.set(code, o); return code; }, has: (c) => on.has(c), drop: (c) => on.delete(c) } };
  T = createTournaments({ db: st.db, clock, random, servers: servers ?? [game ?? standIn], log: (x) => logs.push(x) });
  const page = async (who = null) => {
    const ws = fakeSocket();
    ws.pl = await T.connect(ws, {}, async () => who);
    ws.cup = () => ws.sent.filter((m) => m.op === "cup").at(-1);
    ws.said = () => ws.sent.filter((m) => m.op === "say" || m.op === "gone").map((m) => m.text ?? m.op);
    ws.seat = () => ws.sent.filter((m) => m.op === "seat").at(-1);
    ws.op = (o) => (clock.advance(200), ws.msg(o));
    return ws;
  };
  const wait = (ms, step = 250) => { for (let k = 0; k < ms; k += step) clock.advance(step), T.tick(); };
  /** The tournament's clock till its phase is one of `phases`. */
  const till = (ws, phases, ms = 120_000) => { for (let k = 0; k < ms && !phases.includes(ws.cup().cup.phase); k += 250) clock.advance(250), T.tick(); return ws.cup().cup.phase; };
  return { T, st, clock, random, game, logs, opened, on, page, wait, till, end: (places) => { const g = opened.at(-1); on.delete(g.code); return T.over(g.key, g.seats.map((s, k) => ({ seat: s.seat, place: places[k] ?? null }))); } };
}

test("a best of three, one on one: the code, the coin called by the one who joined, picks in turn, no game twice, the champion", async () => {
  const w = setup(), a = await w.page({ account: 7, name: "@ann" }), b = await w.page();
  a.op({ op: "new", games: 3 });
  const code = a.cup().cup.code;
  assert.match(code, /^[A-Z]{6}$/);
  a.op({ op: "start" });
  assert.match(a.said().at(-1), /takes two/);
  b.op({ op: "join", code });
  assert.equal(b.cup().cup.seats.length, 2);
  b.op({ op: "set", games: 10 });
  assert.equal(a.cup().cup.games, 3, "only the host picks how many");
  a.op({ op: "start" });
  assert.equal(a.cup().cup.phase, "call");
  assert.equal(a.cup().cup.caller, b.cup().you, "the one who joined calls it");
  a.op({ op: "call", side: "heads" });
  assert.equal(a.cup().cup.phase, "call", "not the host's to call");
  b.op({ op: "call", side: "tails" });
  const { toss } = a.cup().cup;
  assert.deepEqual([toss.kind, toss.order.length], ["coin", 2]);
  w.till(a, ["pick"]);
  const by = { [a.cup().you]: a, [b.cup().you]: b }, pickers = [];
  for (const [k, game] of ["golf", "tennis", "skate"].entries()) {
    const v = a.cup().cup, me = by[v.picker], other = me === a ? b : a;
    pickers.push(v.picker);
    other.op({ op: "pick", game });
    assert.equal(a.cup().cup.phase, "pick", "only whose turn it is");
    if (k) {
      me.op({ op: "pick", game: "golf" });
      assert.match(me.said().at(-1), /played/);
    }
    me.op({ op: "pick", game });
    const p = me.cup();
    assert.equal(p.cup.phase, "play");
    assert.equal(p.cup.game.href, `/${LAUNCH_SPORTS.find((g) => g.id === game).word}?party=${p.cup.game.code}`);
    assert.equal(w.T.pass(p.pass).seat, p.you, "each page its own pass");
    assert.notEqual(p.pass, other.cup().pass);
    assert.ok(w.end([1, 2]));
    assert.equal(w.T.pass(p.pass), null, "good for that game alone");
    if (k < 2) assert.equal(w.till(a, ["pick"]), "pick");
  }
  assert.deepEqual(pickers, [toss.order[0], toss.order[1], toss.order[0]], "in turn");
  assert.equal(w.till(a, ["over"]), "over");
  assert.deepEqual(a.cup().cup.champs, [a.cup().you]);
  assert.deepEqual(a.cup().cup.table.map((r) => r.points), [3, 0]);
  b.op({ op: "again" });
  assert.equal(b.cup().cup.phase, "over", "the host starts the next");
  a.op({ op: "again" });
  assert.deepEqual([a.cup().cup.phase, a.cup().cup.seats.length, a.cup().cup.results.length], ["lobby", 2, 0]);
  w.T.stop();
  w.st.close();
});

test("eight with computer players: dice, everyone's points by place, tennis greyed out; a tie at the top is one more game", async () => {
  const w = setup(), a = await w.page(), b = await w.page(), c = await w.page();
  a.op({ op: "new", games: 5, npcs: 9, level: "hard" });
  assert.equal(a.cup().cup.npcs, PLAYERS_MAX - 1);
  const code = a.cup().cup.code;
  b.op({ op: "join", code });
  c.op({ op: "join", code });
  assert.equal(a.cup().cup.npcs, PLAYERS_MAX - 3, "a person before a computer player");
  a.op({ op: "start" });
  const v = a.cup().cup;
  assert.equal(v.phase, "toss");
  assert.equal(v.toss.kind, "dice");
  assert.equal(v.seats.filter((s) => s.npc).length, 5);
  assert.equal(new Set(v.seats.map((s) => s.name)).size, 8, "eight names");
  const late = await w.page();
  late.op({ op: "join", code });
  assert.match(late.said().at(-1), /started already/);
  for (let k = 0; k < 5; k++) {
    assert.equal(w.till(a, ["pick"]), "pick");
    assert.match(a.cup().cup.offers.find((o) => o.id === "tennis").why, /^4 at most$/);
    const p = [a, b, c].find((x) => x.cup().you === a.cup().cup.picker);
    if (p) p.op({ op: "pick", game: "any" });
    assert.equal(w.till(a, ["play"]), "play", "a computer player picks by itself");
    assert.equal(w.opened.at(-1).level, "hard");
    // the first two trade places, a last game level: they end level at the top
    w.end(k === 4 ? [1, 1, 3, 4, 5, 6, 7, 8] : k % 2 ? [2, 1, 3, 4, 5, 6, 7, 8] : [1, 2, 3, 4, 5, 6, 7, 8]);
  }
  assert.equal(new Set(w.opened.map((g) => g.game)).size, 5, "five different games");
  assert.equal(w.till(a, ["pick"]), "pick");
  assert.deepEqual([...a.cup().cup.tie].sort((x, y) => x - y), [a.cup().you, b.cup().you], "level at the top: the two of them");
  assert.equal(a.cup().cup.picker, null, "nobody's pick");
  w.till(a, ["play"]);
  assert.equal(w.opened.at(-1).seats.length, 2);
  assert.equal(c.cup().pass, undefined, "the others watch the table");
  w.end([2, 1]);
  assert.equal(w.till(a, ["over"]), "over");
  assert.deepEqual(a.cup().cup.champs, [b.cup().you]);
  assert.equal(a.cup().cup.results.filter((r) => !r.tie).length, 5);
  w.T.stop();
  w.st.close();
});

test("away and gone: no pick in time is a surprise; one who leaves is passed over; the last one left wins; a game that broke off is picked again", async () => {
  const w = setup(), a = await w.page(), b = await w.page(), c = await w.page();
  a.op({ op: "new", games: 3 });
  const code = a.cup().cup.code;
  for (const p of [b, c]) p.op({ op: "join", code });
  a.op({ op: "start" });
  w.till(a, ["pick"]);
  assert.equal(w.till(a, ["play"], TOURNAMENTS.pickMs + 1000), "play");
  // its server lost it
  const first = a.cup().cup, n = w.opened.length;
  w.on.clear();
  w.wait(6000);
  assert.equal(a.cup().cup.phase, "pick");
  assert.equal(a.cup().cup.picker, first.picker ?? a.cup().cup.picker);
  assert.equal(a.cup().cup.results.length, 0, "it doesn't count");
  assert.match(a.said().at(-1), /pick another game/);
  w.till(a, ["play"]);
  assert.equal(w.opened.length, n + 1);
  w.end([3, 1, 2]);
  // b's page goes (their place is kept, their token takes it back); then they leave for good
  const { token } = b.seat();
  b.close();
  assert.equal(a.cup().cup.seats[1].here, false);
  const b2 = await w.page();
  b2.op({ op: "join", code, token });
  assert.equal(b2.cup().you, a.cup().cup.seats[1].id);
  w.till(a, ["pick"]);
  b2.op({ op: "leave" });
  assert.equal(a.cup().cup.seats[1].gone, true);
  assert.notEqual(a.cup().cup.picker, a.cup().cup.seats[1].id);
  c.op({ op: "leave" });
  assert.deepEqual([a.cup().cup.phase, a.cup().cup.champs], ["over", [a.cup().you]]);
  const x = await w.page();
  x.op({ op: "join", code: "QQQQQQ" });
  assert.match(x.said().at(-1), /No tournament has the code/);
  w.T.stop();
  w.st.close();
});

test("a restart in the middle: the table, the game that's on and everyone's place are there again", async () => {
  const w = setup(), a = await w.page({ account: 7, name: "@ann" });
  a.op({ op: "new", games: 3, npcs: 3 });
  a.op({ op: "start" });
  w.till(a, ["play"]);
  w.end([2, 1, 3, 4]);
  w.till(a, ["play"]);
  const { cup, pass } = a.cup();
  w.T.stop();
  assert.equal(a.closed.code, 1012);
  const w2 = setup({ clock: w.clock, st: w.st, servers: [{ cup: { games: LAUNCH_SPORTS.map((g) => g.id), most: () => 8, open: () => "YYYYYY", has: () => true, drop() {} } }] });
  w2.T.wake();
  assert.equal(w2.T.pass(pass)?.key, `${cup.code}:2`);
  assert.deepEqual(w2.T.seatOf(7), { code: cup.code, live: true, away: true }, "the Rejoin bar finds it");
  const a2 = await w2.page({ account: 7, name: "@ann" });
  a2.op({ op: "join", code: cup.code });
  assert.equal(a2.cup().pass, pass);
  assert.equal(a2.cup().cup.results.length, 1);
  assert.ok(w2.T.over(`${cup.code}:2`, cup.seats.map((s, k) => ({ seat: s.id, place: k + 1 }))));
  w2.T.stop();
  w.st.close();
});

/* ---------- every game server plays one ---------- */
const run = (srv, extra = () => {}) => (clock, ms, step, done) => {
  for (let k = 0; k < ms && !done(); k += step) clock.advance(step), extra(srv), srv.tick();
};
/** id → { make(ctx) → its server; go(w, ms, done): its clock; and how its page comes in, when that's not { op: "join" } }. */
const PLAYS = {
  racing: { make: createRacing, step: 100, mins: 9, extra: (s) => s.driveAll?.() },
  skiing: { make: createSkiing, step: 100, mins: 12, extra: (s) => s.driveAll?.() },
  climbing: { make: createClimbing, step: 100, mins: 5, extra: (s) => s.driveAll?.() },
  surfing: { make: createSurfing, step: 100, mins: 5, extra: (s) => s.driveAll?.() },
  colosseum: { make: (o) => createColosseum({ ...o, realm: null }), step: 100, mins: 10 },
  skate: { make: createSkate, step: 100, mins: 5, t: true },
};
for (const id of ["soccer", "football", "hoops", "tennis", "slugger", "bowling", "hockey", "volley"]) PLAYS[id] = { make: createSports, step: 1000 / 30, mins: 11 };

/** A tournament of `people` and `npcs` up to the first pick, which is `id`; everyone's page then goes to it. */
async function sendTo(id, { people = 2, npcs = 1, P = PLAYS[id], seed = 5 } = {}) {
  const w = setup({ make: P.make, seed }), pages = [];
  for (let k = 0; k < people; k++) pages.push(await w.page(k ? null : { account: 7, name: "@ann" }));
  pages[0].op({ op: "new", games: 3, npcs, level: "easy" });
  const code = pages[0].cup().cup.code;
  for (const p of pages.slice(1)) p.op({ op: "join", code });
  pages[0].op({ op: "start" });
  w.till(pages[0], ["pick"]);
  const C = w.T.rooms.get(code);
  C.picker = pages[0].cup().you; // (whoever won the toss: the test picks)
  pages[0].op({ op: "pick", game: id });
  assert.equal(pages[0].cup().cup.phase, "play", `${id}: ${pages[0].said().at(-1)} ${w.logs.join(" | ")}`);
  return { ...w, pages, C, code: pages[0].cup().cup.game.code };
}
/** The game's own page of tournament page `p`, sent there with its pass. */
async function gamePage(w, p, { t = false } = {}, cup = p.cup().pass) {
  const ws = fakeSocket();
  await w.game.connect(ws, { sendCup: w.T.pass(cup) }, async () => p.pl.account ? { account: p.pl.account, name: p.pl.name } : null);
  ws.msg(t ? { t: "join", code: w.code } : { op: "join", code: w.code });
  await flush();
  return ws;
}
const said = (ws) => ws.sent.filter((m) => m.op === "say" || m.t === "say").map((m) => m.text);

test("every game on the launch pad can be played in a tournament, so one added there is in it by itself", () => {
  const known = new Set([...Object.keys(PLAYS), "golf", "royale"]);
  for (const g of LAUNCH_SPORTS) assert.ok(known.has(g.id), `${g.id} is on the launch pad: give its server a cup (meta/cupgame.mjs) and play one here`);
  const clock = clockAt(), st = store(clock), o = { db: st.db, clock };
  const servers = [createGolf(o), createSports(o), createColosseum(o), createRacing(o), createSkiing(o), createRoyale(o), createSkate(o), createSurfing(o), createClimbing(o)];
  const T = createTournaments({ ...o, servers });
  for (const g of LAUNCH_SPORTS) assert.ok(T.games().includes(g.id), `${g.id}: its server has no cup`);
  for (const s of servers) for (const id of s.cup.games) assert.ok(LAUNCH_SPORTS.some((g) => g.id === id) && s.cup.most(id) >= 2, id);
  st.close();
});

for (const [id, P] of Object.entries(PLAYS))
  test(`${id}: opened by a tournament, its own players alone, off by itself, and everyone's place back`, async () => {
    const w = await sendTo(id), go = run(w.game, P.extra), [a, b] = w.pages;
    // someone with the code alone doesn't get in
    const x = fakeSocket();
    await w.game.connect(x, {}, async () => null);
    x.msg(P.t ? { t: "join", code: w.code } : { op: "join", code: w.code });
    await flush();
    assert.ok(said(x).includes(NOT_YOURS), `${id}: ${said(x)}`);
    const pa = await gamePage(w, a, P), pb = await gamePage(w, b, P);
    assert.deepEqual([said(pa), said(pb)], [[], []], id);
    const R = [...w.game.rooms?.values?.() ?? []].find((r) => r.code === w.code);
    if (R) assert.equal(R.phase, "room");
    const done = () => w.C.phase !== "play", t0 = w.clock();
    go(w.clock, CUPGAME.breathMs + 2000, P.step, done);
    if (R) assert.notEqual(R.phase, "room", `${id}: it's off once both are in`);
    assert.ok(a.cup().cup.game.left > 60_000, `${id}: how long it can take is said`);
    // one page drops and comes back with its pass, to the same place
    pb.close();
    go(w.clock, 1000, P.step, done);
    const pb2 = await gamePage(w, b, P);
    assert.deepEqual(said(pb2).filter((t) => /isn't|not |other|started/i.test(t)), [], `${id}: back in`);
    go(w.clock, P.mins * 60_000, P.step, done);
    assert.equal(w.C.phase, "board", `${id}: still ${w.C.phase} after ${Math.round((w.clock() - t0) / 1000)} s: ${w.logs.slice(-4).join(" | ")}`);
    const r = w.C.results[0];
    assert.equal(r.places.length, 3);
    assert.ok(r.places.some((p) => p.place === 1), JSON.stringify(r));
    for (const p of r.places) assert.ok(p.place === null || (p.place >= 1 && p.place <= 3), JSON.stringify(r.places));
    assert.ok(r.places.filter((p) => p.place != null).length >= 2, `${id}: ${JSON.stringify(r.places)}`);
    w.T.stop();
    w.game.stop?.();
    w.st.close();
  });

test("golf: three holes at everyone's own pace, eight balls at once; a pass is the way back to your own ball", async () => {
  const w = await sendTo("golf", { people: 3, npcs: 5, P: { make: (o) => createGolf({ ...o, caddies: [{ id: "sendy", name: "Sendy" }] }) }, seed: 21 }), g = w.game, { code } = w;
  const who = (p) => ({ account: p.pl.account, name: p.pl.name, cup: w.T.pass(p.cup().pass) });
  assert.throws(() => g.start({ account: 0, name: "Guest" }, { group: code, join: true }), new RegExp(NOT_YOURS.slice(0, 20)));
  const rounds = w.pages.map((p) => g.start(who(p), { group: code, join: true, caddy: "sendy" }));
  assert.deepEqual(rounds.map((r) => [r.holes, Boolean(r.go), r.partner]), [[3, false, null], [3, false, null], [3, false, null]]);
  const sec = (n, step = 1) => { for (let k = 0; k < n; k += step) { w.clock.advance(step * 1000); for (const r of rounds) g.group(code, r.id, r.token); g.cupsTick(); } };
  sec(5);
  const v = g.group(code, rounds[0].id, rounds[0].token);
  assert.deepEqual([v.cup, v.started, v.members.length, v.away, v.turn, v.open], [true, true, 8, null, null, false]);
  // the first plays on without waiting for anyone; the second leaves; the third never swings
  const again = g.start(who(w.pages[0]), { group: code, join: true });
  assert.equal(again.id, rounds[0].id);
  rounds[0] = again;
  for (let k = 0; k < 60 && g.state(again.id, again.token).state === 0; k++) {
    const s = g.state(again.id, again.token), c = g.caddy(again.id, again.token);
    g.shot(again.id, again.token, { club: c.club, aim: c.aim, power: c.club === "P" ? Math.sqrt((c.dist + 0.4) / 32) : 1, acc: 0 });
    const n = g.state(again.id, again.token);
    assert.ok(n.strokes !== s.strokes || n.hole !== s.hole || n.state === 1);
    sec(2, 2);
  }
  assert.equal(g.state(again.id, again.token).state, 1);
  g.quit(rounds[1].id, rounds[1].token);
  assert.equal(w.C.phase, "play");
  sec(15 * 60, 5);
  assert.equal(w.C.phase, "board", w.logs.slice(-3).join(" | "));
  const at = Object.fromEntries(w.C.results[0].places.map((p) => [p.id, p.place])), [a, b, c] = w.pages.map((p) => at[p.cup().you]);
  assert.equal(b, null, "one who left has no place");
  assert.equal(c, 7, "one who never swung is last of the rest");
  assert.ok(a >= 1 && a < 7, `${a}`);
  const rows = g._q.groupAll.all(code).filter((r) => !rounds.some((x) => x.id === r.id));
  assert.ok(rows.length === 5 && rows.every((r) => r.state === 1), "every computer golfer played in");
  assert.equal(g.board().length, 0, "a short round isn't on the board");
  w.T.stop();
  w.st.close();
});

test("golf: the computer golfers swing for real, truer the harder", () => {
  const clock = clockAt(), st = store(clock), g = createGolf({ db: st.db, clock, random: mulberry(4), caddies: [{ id: "sendy", name: "Sendy" }] }), avg = {};
  for (const level of ["easy", "hard"]) {
    const totals = [];
    for (let k = 0; k < 2; k++) {
      const key = `${level}${k}:1`, code = g.cup.open({ key, level, seats: [{ seat: 1, name: "p" }, ...[2, 3, 4, 5, 6, 7, 8].map((s) => ({ seat: s, name: `n${s}`, npc: `n${s}` }))] });
      const me = g.start({ account: 0, name: "p", cup: { key, seat: 1, name: "p" } }, { group: code });
      for (let i = 0; i < 6; i++) clock.advance(1000), g.group(code, me.id, me.token), g.cupsTick();
      g.quit(me.id, me.token); // (nobody to wait for: they play in)
      for (let i = 0; i < 40; i++) clock.advance(1000), g.cupsTick();
      totals.push(...g._q.groupAll.all(code).filter((r) => r.id !== me.id).map((r) => r.total));
    }
    assert.ok(totals.length === 14 && totals.every((n) => n >= 6 && n <= 30), totals.join());
    avg[level] = totals.reduce((a, b) => a + b, 0) / totals.length;
  }
  assert.ok(avg.hard + 1 < avg.easy, JSON.stringify(avg));
  st.close();
});

test("arenas: a free-for-all of the tournament's own, its computer players by name; places from the match; a duel for two", async () => {
  const spawned = [];
  const make = (o) => createRoyale({ ...o, spawn: (spec) => { const h = {}, x = { spec, on: (e, f) => (h[e] = f), emit: (e, m) => h[e]?.(m), postMessage() {}, terminate() { h.exit?.(); } }; spawned.push(x); return x; } });
  const w = await sendTo("royale", { people: 3, npcs: 3, P: { make } });
  assert.match(w.pages[0].cup().cup.game.href, /^\/arenas\?map=[\w-]+&party=[A-Z]{6}$/);
  const [pa, pb] = [await gamePage(w, w.pages[0], { t: true }), await gamePage(w, w.pages[1], { t: true })];
  const tick = (ms) => { for (let k = 0; k < ms; k += 250) w.clock.advance(250), w.game.tick(); };
  tick(10_000);
  assert.equal(spawned.length, 0, "the third has a while to get there");
  tick(CUPGAME.joinMs);
  assert.equal(spawned.length, 1);
  const { spec } = spawned[0], names = w.C.seats.filter((s) => s.npc).map((s) => s.name);
  assert.deepEqual([spec.arena, spec.mode, spec.people.length, spec.bots], [true, "ffa", 2, names]);
  assert.ok(pa.sent.some((m) => m.t === "start" && m.arena) && pb.sent.some((m) => m.t === "start"));
  // the third turns up now: the next game, then
  const pc = await gamePage(w, w.pages[2], { t: true });
  assert.match(said(pc).at(-1), /started without you/);
  // the match really plays the six (five here), by those names
  const M = createArenaMatch({ ...spec, botNames: ["Nobody"] }), all = [...M.players.values()];
  assert.deepEqual(all.filter((p) => p.bot).map((p) => p.name), names);
  assert.equal(all.length, 5);
  const [x, y] = spec.people.map((p) => p.pid);
  spawned[0].emit("message", { t: "over", over: { places: [{ pid: "bot1", bot: true, place: 1 }, { pid: x, place: 2 }, { pid: "bot0", bot: true, place: 3 }, { pid: "bot2", bot: true, place: 4 }, { pid: y, place: 5, gone: true }] } });
  const at = Object.fromEntries(w.C.results[0].places.map((p) => [p.id, p.place])), npc = w.C.seats.filter((s) => s.npc).map((s) => at[s.id]);
  assert.deepEqual([at[w.pages[0].cup().you], at[w.pages[1].cup().you], at[w.pages[2].cup().you], npc], [2, null, null, [3, 1, 4]]);
  w.T.stop();
  w.game.stop();
  w.st.close();
  const two = await sendTo("royale", { people: 2, npcs: 0, P: { make } });
  for (const p of two.pages) await gamePage(two, p, { t: true });
  for (let k = 0; k < 20; k++) two.clock.advance(250), two.game.tick();
  assert.deepEqual([spawned[1].spec.mode, spawned[1].spec.people.length], ["duel", 2]);
  // its thread dies: the tournament picks another game
  spawned[1].emit("exit");
  two.wait(6000);
  assert.equal(two.C.phase, "pick");
  two.T.stop();
  two.game.stop();
  two.st.close();
});

/* ---------- the pages ---------- */
const read = (f) => readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");

test("every game's page brings its pass: its socket's address goes through cupUrl, golf's round has it, and the strip loads over it", () => {
  for (const f of ["js/engine/rejoin.js", "js/meta/royale/net.js", "js/meta/skate/net.js"]) {
    const src = read(f), all = src.match(/new WebSocket\(/g) ?? [];
    assert.equal((src.match(/new WebSocket\(cupUrl\(/g) ?? []).length, all.length, f);
  }
  // (a game page opens no socket of its own but by one of those)
  for (const f of ["racing", "skiing", "surfing", "climbing", "sports", "golf"]) assert.doesNotMatch(read(`js/${f}/main.js`), /new WebSocket\(/, f);
  assert.match(read("js/golf/main.js"), /cupHere\(\)\?\.pass/);
  assert.match(read("js/engine/rejoin.js"), /cupHere\(\)\) import\("\.\.\/party\/cup\.js"\)/);
  // a guest in a tournament is never asked at a page's door who they are (engine/title.js, main.js: the same key)
  for (const f of ["js/tournaments/main.js", "js/engine/title.js"]) assert.match(read(f), /sessionStorage\.setItem\("title\.guest", "1"\)/, f);
  assert.match(read("js/main.js"), /sessionStorage\.getItem\("title\.guest"\) === "1"/);
  assert.match(read("js/results/sheet.js"), /if \(cupHere\(\)\) actions = \{ share: false \}/, "no Play again in the middle of a tournament");
});

test("the pass is good on its game's page alone, in this tab alone; a tournament's own socket never carries it", async () => {
  const kept = new Map();
  globalThis.sessionStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  globalThis.location = { pathname: "/racing" };
  try {
    const { cupHere, cupUrl, keepCup } = await import("../../public/js/party/cuppass.js");
    assert.equal(cupUrl("wss://x/api/rh/racing"), "wss://x/api/rh/racing");
    keepCup({ code: "ABCDEF", token: "t", seat: 1, pass: "p&1", path: "/racing", game: "racing", party: "GHJKLM" });
    assert.equal(cupHere().party, "GHJKLM");
    assert.equal(cupUrl("wss://x/api/rh/racing"), "wss://x/api/rh/racing?cup=p%261");
    assert.equal(cupUrl("wss://x/api/rh/racing?net=testnet"), "wss://x/api/rh/racing?net=testnet&cup=p%261");
    assert.equal(cupUrl("wss://x/api/rh/tournaments"), "wss://x/api/rh/tournaments");
    globalThis.location.pathname = "/golf";
    assert.equal(cupHere(), null);
    keepCup(null);
    globalThis.location.pathname = "/racing";
    assert.equal(cupHere(), null);
  } finally {
    delete globalThis.sessionStorage;
    delete globalThis.location;
  }
});

test("under Games in the Menu and first on the launch pad's sports, never in the list its own games come from, never in the Universe", () => {
  assert.equal(TOURNAMENT.word, "tournaments");
  assert.ok(!LAUNCH_SPORTS.some((s) => s.word === TOURNAMENT.word));
  assert.ok(MENU_GAMES.includes("tournaments") && !UNIVERSE_OWN.includes("tournaments") && !WORLD_OWN.includes("tournaments"));
  assert.match(read("js/meta/sendlings/launch.js"), /lp-cup/);
  assert.equal(resolve("/tournaments").page, "sendtournaments/index.html");
});
