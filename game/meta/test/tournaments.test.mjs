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
import { createMatch } from "../royale-match.mjs";
import { catalogueOf } from "../../public/js/meta/royale/map.js";
import { MODES as ARENA_MODES } from "../../public/js/meta/royale/modes.js";
import { anyOf, canBe, groupsOf, keyOf, kept, known, openIn, refusal, sayWay, settle, standard, wrongWith } from "../../public/js/tournaments/ways.js";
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
  const cups = { begun: (...a) => T.begun(...a), fell: (...a) => T.fell(...a), over: (...a) => T.over(...a) }, ctx = { db: st.db, clock, random, cups, log: (x) => logs.push(x) };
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

test("a restart in the middle of a pick: what was open is open still, and played when the time's up", async () => {
  const ways = [{ id: "course", name: "Track", options: [{ id: "a", name: "A" }, { id: "b", name: "B" }] }], opened = [];
  const server = { cup: { games: LAUNCH_SPORTS.map((g) => g.id), most: () => 8, ways: (id) => (id === "racing" ? ways : []), open: (o) => (opened.push(o), "YYYYYY"), has: () => true, drop() {} } };
  const w = setup({ servers: [server] }), a = await w.page({ account: 7, name: "@ann" }), b = await w.page({ account: 8, name: "@bo" });
  a.op({ op: "new", games: 3 });
  b.op({ op: "join", code: a.cup().cup.code });
  a.op({ op: "start" });
  w.till(a, ["pick"]);
  const { code, picker } = a.cup().cup, me = picker === a.cup().you ? a : b;
  me.op({ op: "pick", game: "racing", way: { course: "b" }, hold: true });
  w.T.stop();
  const w2 = setup({ clock: w.clock, st: w.st, servers: [server] });
  w2.T.wake();
  const back = await w2.page({ account: me === a ? 7 : 8, name: "@x" });
  back.op({ op: "join", code });
  assert.deepEqual([back.cup().cup.phase, back.cup().cup.draft], ["pick", { id: "racing", way: { course: "b" }, says: "B" }]);
  w2.wait(TOURNAMENTS.pickMs + 1000);
  assert.deepEqual(opened.map((o) => [o.game, o.way]), [["racing", { course: "b" }]]);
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
for (const id of ["soccer", "football", "hoops", "tennis", "slugger", "bowling", "hockey", "volley"]) PLAYS[id] = { make: createSports, step: 1000 / 30, mins: 24 };

/** A tournament of `people` and `npcs` up to the first pick, which is `id`; everyone's page then goes to it. */
async function sendTo(id, { people = 2, npcs = 1, P = PLAYS[id], seed = 5, way } = {}) {
  const w = setup({ make: P.make, seed }), pages = [];
  for (let k = 0; k < people; k++) pages.push(await w.page(k ? null : { account: 7, name: "@ann" }));
  pages[0].op({ op: "new", games: 3, npcs, level: "easy" });
  const code = pages[0].cup().cup.code;
  for (const p of pages.slice(1)) p.op({ op: "join", code });
  pages[0].op({ op: "start" });
  w.till(pages[0], ["pick"]);
  const C = w.T.rooms.get(code);
  C.picker = pages[0].cup().you; // (whoever won the toss: the test picks)
  pages[0].op({ op: "pick", game: id, ...(way ? { way } : {}) });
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
    if (R?.phase) assert.equal(R.phase, "room");
    const done = () => w.C.phase !== "play", t0 = w.clock();
    go(w.clock, CUPGAME.breathMs + 2000, P.step, done);
    if (R?.phase) assert.notEqual(R.phase, "room", `${id}: it's off once both are in`);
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
  const w = await sendTo("royale", { people: 3, npcs: 3, P: { make }, way: { mode: "ffa" } });
  assert.match(w.pages[0].cup().cup.game.href, /^\/arenas\?map=[\w-]+&party=[A-Z]{6}$/);
  const [pa, pb] = [await gamePage(w, w.pages[0], { t: true }), await gamePage(w, w.pages[1], { t: true })];
  const tick = (ms) => { for (let k = 0; k < ms; k += 250) w.clock.advance(250), w.game.tick(); };
  tick(10_000);
  assert.equal(spawned.length, 0, "the third has a while to get there");
  tick(CUPGAME.joinMs);
  assert.equal(spawned.length, 1);
  const { spec } = spawned[0], names = w.C.seats.filter((s) => s.npc).map((s) => s.name);
  assert.deepEqual([spec.arena, spec.mode, spec.people.length, spec.bots, spec.fill], [true, "ffa", 2, names, false]);
  assert.ok(pa.sent.some((m) => m.t === "start" && m.arena) && pb.sent.some((m) => m.t === "start"));
  // the third turns up now: the next game, then (and everyone's page, the hall's too, knows who missed the start)
  const late = w.pages[2].cup().you;
  for (const p of w.pages) assert.deepEqual([p.cup().cup.game.out, p.cup().cup.game.late], [[late], [late]]);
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
  const two = await sendTo("royale", { people: 2, npcs: 0, P: { make }, way: { mode: "duel", map: "market" } });
  assert.match(two.pages[0].cup().cup.game.href, /^\/arenas\?map=market&/);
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

test("only one of them turned up, and nobody else to meet: an arena, a battle royale or a fight is theirs at once, and nothing's started", async () => {
  const spawned = [], royale = (o) => createRoyale({ ...o, spawn: (spec) => (spawned.push(spec), { on() {}, postMessage() {}, terminate() {} }) });
  for (const [id, way, P, people = 2] of [["royale", { mode: "ffa" }, { make: royale, t: true }], ["royale", { mode: "squad" }, { make: royale, t: true }], ["royale", { mode: "tdm" }, { make: royale, t: true }], ["colosseum", { mode: "duel" }, PLAYS.colosseum], ["colosseum", { mode: "ffa" }, PLAYS.colosseum, 3]]) {
    const w = await sendTo(id, { people, npcs: 0, P, way }), [a, ...rest] = w.pages.map((p) => p.cup().you);
    await gamePage(w, w.pages[0], P);
    const go = (ms) => { for (let k = 0; k < ms && w.C.phase === "play"; k += 250) w.clock.advance(250), w.game.tick(); };
    go(CUPGAME.joinMs - 5000);
    assert.equal(w.C.phase, "play", `${id} ${way.mode}: the rest have their time to get there`);
    go(6000);
    assert.equal(w.C.phase, "board", `${id} ${way.mode}`);
    assert.deepEqual([Object.fromEntries(w.C.results[0].places.map((p) => [p.id, p.place])), w.C.results[0].points[a] > 0], [{ [a]: 1, ...Object.fromEntries(rest.map((b) => [b, null])) }, true], `${id} ${way.mode}`);
    w.T.stop(), w.game.stop?.(), w.st.close();
  }
  assert.equal(spawned.length, 0);
});

test("late to a team sport: a computer player has held their place, and it's theirs as they come in; one who never comes has no place", async () => {
  for (const comes of [true, false]) {
    const P = PLAYS.soccer, w = await sendTo("soccer", { people: 2, npcs: 1 }), go = run(w.game), [a, b] = w.pages.map((p) => p.cup().you), pa = await gamePage(w, w.pages[0], P);
    const R = [...w.game.rooms.values()].find((r) => r.code === w.code), name = w.C.seats.find((s) => s.id === b).name, mine = () => R.match.roster.find((r) => r.name === name);
    go(w.clock, CUPGAME.joinMs - 5000, 250, () => false);
    assert.equal(R.phase, "room", "everyone has a while to get there");
    go(w.clock, 30_000, P.step, () => R.phase === "live");
    assert.deepEqual([R.phase, R.members.length, R.match.S.humans.length, mine().away, mine().human], ["live", 2, 1, true, true], "theirs, and an NPC plays it");
    assert.equal(R.cup.sides[a] === R.cup.sides[b], false);
    assert.equal(w.pages[1].cup().cup.game.late, undefined, "they've missed nothing");
    go(w.clock, 20_000, P.step, () => false);
    let pb = null;
    if (comes) {
      pb = await gamePage(w, w.pages[1], P);
      assert.deepEqual([said(pb), R.match.S.humans.length, mine().away, mine().human], [[], 2, undefined, true], "straight in");
      const key = String(mine().id), h = R.match.S.humans.find((x) => x.key === key), at = R.match.S.ath[h.ath], was = [at.x, at.z];
      assert.deepEqual([h.side, R.members.some((p) => p.never)], [R.cup.sides[b], false]);
      assert.ok(pb.sent.some((m) => m.op === "snap"), "and sees the match at once");
      const pl = R.members.find((p) => String(p.id) === key);
      for (let k = 0; k < 60; k++) pb.msg({ op: "in", x: 1, z: 0 }), w.clock.advance(P.step), w.game.tick();
      const now = R.match.S.ath[R.match.S.humans.find((x) => x.key === String(pl.id)).ath];
      assert.ok(Math.hypot(now.x - was[0], now.z - was[1]) > 0.5, "they steer it");
    }
    go(w.clock, P.mins * 60_000, P.step, () => w.C.phase !== "play");
    const at = Object.fromEntries(w.C.results[0].places.map((p) => [p.id, p.place]));
    assert.ok(at[a] >= 1 && (comes ? at[b] >= 1 : at[b] === null), JSON.stringify(at));
    if (!comes) assert.ok(!R.members.some((p) => p.never) && pa.sent.some((m) => m.op === "over"));
    w.T.stop(), w.game.stop?.(), w.st.close();
  }
});

/* ---------- how it's played: any mode of any game ---------- */
const WAYS = [
  { id: "mode", name: "Mode", tabs: [{ name: "Small", of: ["duel", "tag"] }, { name: "Big", of: ["war"] }], options: [{ id: "duel", name: "Duel", most: 2 }, { id: "tag", name: "Tag" }, { id: "war", name: "War", say: "The whole war", long: true, least: 3 }] },
  { id: "map", name: "Map", when: { group: "mode", of: ["duel", "tag"] }, options: [{ id: "a", name: "A" }, { id: "b", name: "B" }] },
  { id: "laps", name: "Laps", amount: true, std: "2", options: [{ id: "1", name: "1" }, { id: "2", name: "2", say: "2 laps" }, { id: "9", name: "9", most: 2 }] },
];

test("ways: what fits how many, what's left unsaid is the usual or a surprise, what's been played is gone, in words", () => {
  assert.deepEqual(wrongWith(WAYS), []);
  const map = (o) => o.map((x) => x.id);
  assert.deepEqual(map(openIn(WAYS, WAYS[0], 2)), ["duel", "tag"]);
  assert.deepEqual(map(openIn(WAYS, WAYS[0], 5)), ["tag", "war"]);
  assert.equal(standard(WAYS, WAYS[2], 2), "2");
  assert.equal(standard(WAYS, WAYS[0], 2), null, "nobody's word is a surprise");
  // whole from a part; a map is nothing to a war; a page's odd words are nobody's
  assert.deepEqual(settle(WAYS, { mode: "war", map: "b", laps: "1" }, 4), { mode: "war", laps: "1" });
  assert.deepEqual(settle(WAYS, { mode: "tag", map: "b" }, 4), { mode: "tag", map: "b", laps: "2" });
  assert.deepEqual(known(WAYS, { mode: "toString", map: { a: 1 }, laps: "1", __proto__: null, other: "x" }), { laps: "1" });
  for (const odd of [null, 7, "x", [], ["tag"], { mode: ["tag"] }, { constructor: "a" }]) assert.ok(settle(WAYS, odd, 4)?.mode, JSON.stringify(odd));
  // a surprise never draws the long one, nor one that doesn't fit
  const random = mulberry(3), drawn = new Set();
  for (let k = 0; k < 200; k++) drawn.add(settle(WAYS, null, 4, { random }).mode);
  assert.deepEqual([...drawn], ["tag"]);
  assert.equal(refusal(WAYS, { mode: "duel" }, 4), "Duel: 2 at most");
  assert.equal(refusal(WAYS, { mode: "war" }, 2), "War: 3 or more");
  assert.equal(refusal(WAYS, { mode: "tag", laps: "9" }, 4), "9: 2 at most");
  assert.equal(refusal(WAYS, { mode: "tag", map: "b" }, 4), "");
  // played: told apart by the mode and the map, never mind the laps
  const played = [{ mode: "tag", map: "a", laps: "1" }, { mode: "war", laps: "2" }].map((w) => keyOf(WAYS, w));
  assert.deepEqual(played, ["/tag/a", "/war"]);
  assert.equal(refusal(WAYS, { mode: "tag", map: "a", laps: "2" }, 4, played), "A: played already");
  assert.equal(refusal(WAYS, { mode: "war" }, 4, played), "War: played already");
  assert.deepEqual(map(openIn(WAYS, WAYS[1], 4, played, { mode: "tag" })), ["b"]);
  assert.deepEqual(settle(WAYS, { mode: "tag" }, 4, { played }), { mode: "tag", map: "b", laps: "2" });
  assert.equal(canBe(WAYS, {}, 4, played), true);
  assert.equal(canBe(WAYS, {}, 4, [...played, "/tag/b"]), false, "every way of it played");
  assert.equal(settle(WAYS, null, 4, { played: [...played, "/tag/b"] }), null);
  assert.deepEqual([canBe([], {}, 4, []), canBe([], {}, 4, [""]), keyOf([], {})], [true, false, ""], "a game with one way is played once");
  assert.equal(sayWay(WAYS, { mode: "war", laps: "2" }), "The whole war · 2 laps");
  // on the way there: a map taken before the mode counts till a war's picked; what can't go with the rest is let go
  assert.deepEqual([map(groupsOf(WAYS, {})), map(groupsOf(WAYS, { mode: "war" }))], [["mode", "map", "laps"], ["mode", "laps"]]);
  assert.deepEqual(kept(WAYS, { map: "b", laps: "1" }, 4), { map: "b", laps: "1" });
  assert.deepEqual(kept(WAYS, { mode: "war", map: "b", laps: "9" }, 4), { mode: "war" });
  assert.deepEqual(kept(WAYS, { mode: "tag", map: "a" }, 4, played), { mode: "tag" });
  assert.deepEqual([sayWay(WAYS, { map: "b" }), settle(WAYS, { map: "b" }, 4).map], ["B", "b"]);
  // "this map, in any mode": drawn from the modes it's still free in
  for (let k = 0; k < 40; k++) assert.deepEqual(settle(WAYS, { map: "b" }, 2, { played: ["/tag/b"] }), { mode: "duel", map: "b", laps: "2" });
  assert.deepEqual([anyOf(WAYS[1]), anyOf({ name: "Mode", any: "any small one" })], ["any map", "any small one"]);
});

/** Every game server there is, and each game's list of ways. */
function everyServer(extra = {}) {
  const clock = clockAt(), st = store(clock), o = { db: st.db, clock, random: mulberry(8), ...extra };
  const servers = { golf: createGolf({ ...o, caddies: [{ id: "sendy", name: "Sendy" }] }), sports: createSports(o), colosseum: createColosseum(o), racing: createRacing(o), skiing: createSkiing(o), royale: createRoyale({ ...o, spawn: () => ({ on() {}, postMessage() {}, terminate() {} }) }), skate: createSkate(o), surfing: createSurfing(o), climbing: createClimbing(o) };
  return { clock, st, o, servers, of: new Map(Object.values(servers).flatMap((s) => s.cup.games.map((id) => [id, s]))) };
}
const seatsOf = (n, npcs = 0) => Array.from({ length: n }, (_, k) => ({ seat: k + 1, name: `p${k + 1}`, npc: k >= n - npcs ? `npc${k}` : null }));

test("every game on the launch pad lists how it can be played, with all its own modes in it, and opens exactly what was picked", () => {
  const w = everyServer(), lists = Object.fromEntries(LAUNCH_SPORTS.map((g) => {
    const cup = w.of.get(g.id).cup;
    assert.equal(typeof cup.ways, "function", `${g.id}: give its server's cup its ways (public/js/tournaments/ways.js): [] when there's one way to play it`);
    return [g.id, cup.ways(g.id)];
  }));
  for (const [id, ways] of Object.entries(lists)) {
    assert.deepEqual(wrongWith(ways), [], id);
    for (let n = 2; n <= Math.min(PLAYERS_MAX, w.of.get(id).cup.most(id)); n++) assert.ok(settle(ways, null, n), `${id} for ${n}`);
  }
  const ids = (id, g) => lists[id].find((x) => x.id === g).options.map((o) => o.id);
  assert.deepEqual([ids("racing", "course").length, ids("racing", "laps")], [10, ["1", "2", "3", "5"]]);
  assert.equal(ids("skiing", "course").length, 28);
  assert.ok(ids("skiing", "course").includes("curling"));
  assert.deepEqual([ids("surfing", "spot").length, ids("surfing", "format"), ids("climbing", "wall").length], [10, ["heat", "jam", "tubes", "airs"], 10]);
  assert.deepEqual([ids("golf", "holes"), ids("skate", "secs"), ids("tennis", "size"), ids("bowling", "size")], [["3", "9", "18"], ["60", "120", "180", "300"], ["1", "2"], ["1", "2", "3", "4"]]);
  assert.deepEqual([ids("colosseum", "mode"), ids("colosseum", "rounds")], [["duel", "ffa", "teams"], ["1", "3", "5"]]);
  assert.deepEqual([ids("royale", "mode"), ids("royale", "map").length], [[...Object.keys(ARENA_MODES), "solo", "duo", "squad"], 10]);
  // opened as it was picked, every option of every game once (the lists take turns, so each is asked for with others)
  const room = (s, code) => [...s.rooms.values()].find((r) => r.code === code);
  const as = {
    racing: (s, c) => { const R = room(s, c); return { course: R.course, laps: String(R.laps) }; },
    skiing: (s, c) => ({ course: room(s, c).course }),
    surfing: (s, c) => { const R = room(s, c); return { spot: R.spot, format: R.format, secs: String(R.secs) }; },
    climbing: (s, c) => ({ wall: room(s, c).wall }),
    skate: (s, c) => ({ secs: String(room(s, c).cup.secs) }),
    colosseum: (s, c) => { const R = room(s, c); return { mode: R.mode, rounds: String(R.rounds) }; },
    tennis: (s, c) => ({ size: String(room(s, c).size) }),
    bowling: (s, c) => ({ size: String(room(s, c).size) }),
  };
  for (const [id, look] of Object.entries(as)) {
    const s = w.of.get(id), ways = lists[id], most = Math.max(...ways.map((g) => g.options.length));
    for (let k = 0; k < most; k++) for (const n of [2, 4]) {
      const ask = Object.fromEntries(ways.map((g) => [g.id, g.options[k % g.options.length].id]));
      if (refusal(ways, ask, n)) continue;
      const code = s.cup.open({ game: id, key: `${id}${k}${n}:1`, seats: seatsOf(n), level: "normal", way: ask });
      assert.deepEqual(look(s, code), ask, id);
      s.cup.drop(code);
    }
  }
  // Send Royale says where by its page: an arena's map, or an island of its own
  const r = w.servers.royale;
  assert.match(r.cup.open({ game: "royale", key: "a:1", seats: seatsOf(4), way: { mode: "ctf", map: "temple" } }).page, /^\/arenas\?map=temple$/);
  assert.match(r.cup.open({ game: "royale", key: "b:1", seats: seatsOf(4), way: { mode: "squad", map: "temple" } }).page, /^\/royale\?seed=\d+$/);
  w.st.close();
});

test("the picker's word: a game and how it's played; what they have open is seen and played when the time runs out; nothing twice the same way", async () => {
  const clock = clockAt(), st = store(clock), opened = [];
  const s = everyServer({ clock, db: st.db }), real = new Map([...s.of].map(([id, x]) => [id, x.cup]));
  const stand = { cup: { games: LAUNCH_SPORTS.map((g) => g.id), most: (g) => real.get(g).most(g), ways: (g) => real.get(g).ways(g), open: (o) => (opened.push(o), `ZZZZZ${String.fromCharCode(65 + opened.length)}`), has: () => true, drop() {} } };
  const w = setup({ clock, st, servers: [stand] }), a = await w.page(), b = await w.page();
  a.op({ op: "new", games: 10 });
  b.op({ op: "join", code: a.cup().cup.code });
  a.op({ op: "ways" });
  const lists = a.sent.find((m) => m.op === "ways").ways;
  assert.deepEqual([lists.racing.length, lists.soccer, lists.skiing[0].tabs.length], [2, undefined, 8]);
  a.op({ op: "start" });
  w.till(a, ["pick"]);
  const by = { [a.cup().you]: a, [b.cup().you]: b }, me = () => by[a.cup().cup.picker], other = () => (me() === a ? b : a);
  const end = () => { const g = opened.at(-1); assert.ok(w.T.over(g.key, g.seats.map((x, k) => ({ seat: x.seat, place: k + 1 })))); };
  assert.equal(a.cup().cup.of, 2);
  // looked at: everyone sees it, nobody else can
  other().op({ op: "pick", game: "racing", way: { course: "alpine" }, hold: true });
  assert.equal(a.cup().cup.draft, undefined);
  me().op({ op: "pick", game: "racing", way: { course: "nonsense", laps: "5", hasOwnProperty: 1 }, hold: true });
  assert.deepEqual([b.cup().cup.phase, b.cup().cup.draft], ["pick", { id: "racing", way: { laps: "5" }, says: "5 laps" }]);
  me().op({ op: "pick", game: null, hold: true });
  assert.equal(b.cup().cup.draft, undefined, "back at the list of games");
  // picked
  const alpine = lists.racing[0].options[1];
  me().op({ op: "pick", game: "racing", way: { course: alpine.id, laps: "3" } });
  assert.deepEqual([a.cup().cup.phase, opened[0].game, opened[0].way, a.cup().cup.game.says], ["play", "racing", { course: alpine.id, laps: "3" }, `${alpine.name} · 3 laps`]);
  end();
  assert.equal(a.cup().cup.results[0].says, `${alpine.name} · 3 laps`);
  w.till(a, ["pick"]);
  // the same track again, no; another, yes, by the clock alone
  const o = a.cup().cup.offers.find((x) => x.id === "racing");
  assert.deepEqual([o.why, o.played], [undefined, [`/${alpine.id}`]]);
  me().op({ op: "pick", game: "racing", way: { course: alpine.id, laps: "1" } });
  assert.match(me().said().at(-1), /played already/);
  assert.equal(a.cup().cup.phase, "pick");
  const dune = lists.racing[0].options[2];
  me().op({ op: "pick", game: "racing", way: { course: dune.id }, hold: true });
  w.wait(TOURNAMENTS.pickMs + 500);
  assert.deepEqual([a.cup().cup.phase, opened[1].game, opened[1].way], ["play", "racing", { course: dune.id, laps: "2" }], "the time ran out on what they had open");
  end();
  w.till(a, ["pick"]);
  // a game with one way is played once; an amount makes no way of its own
  me().op({ op: "pick", game: "soccer" });
  assert.deepEqual([opened[2].game, opened[2].way, a.cup().cup.game.says], ["soccer", {}, ""]);
  end();
  w.till(a, ["pick"]);
  me().op({ op: "pick", game: "golf", way: { holes: "9" } });
  assert.deepEqual(opened[3].way, { holes: "9" });
  end();
  w.till(a, ["pick"]);
  const why = (id) => a.cup().cup.offers.find((x) => x.id === id).why;
  assert.deepEqual([why("soccer"), why("golf"), why("racing"), why("skiing")], ["Played", "Played", undefined, undefined]);
  me().op({ op: "pick", game: "golf", way: { holes: "18" } });
  assert.match(me().said().at(-1), /played/);
  // a surprise is a game nobody has had yet, in a way that fits
  for (let k = 4; k < 10; k++) {
    me().op({ op: "pick", game: "any" });
    assert.equal(a.cup().cup.phase, "play");
    end();
    w.till(a, ["pick", "over"]);
  }
  assert.equal(new Set(opened.map((x) => x.game)).size, 9, "only the racing twice, as it was picked");
  for (const x of opened) assert.equal(refusal(lists[x.game] ?? [], x.way, 2), "", x.game);
  w.T.stop();
  st.close();
});

test("whoever's out of a battle royale while the others play on: everyone's told who still stands, once each, in this game alone", async () => {
  const w = setup(), a = await w.page(), b = await w.page();
  a.op({ op: "new", games: 3, npcs: 1 });
  b.op({ op: "join", code: a.cup().cup.code });
  a.op({ op: "start" });
  w.till(a, ["pick"]);
  for (let k = 0; k < 40 && a.cup().cup.phase === "pick"; k++) (a.cup().cup.picker === a.cup().you ? a : b).op({ op: "pick", game: "royale", way: { mode: "solo" } }), w.wait(2000);
  const { key } = w.opened[0], you = a.cup().you;
  assert.equal(a.cup().cup.game.out, undefined);
  w.T.begun(key, 60_000);
  w.T.fell(key, you);
  assert.deepEqual([a.cup().cup.game.out, b.cup().cup.game.out], [[you], [you]]);
  for (const [k, s] of [[key, you], [key, 99], ["nobody:1", b.cup().you], [`${key}9`, b.cup().you]]) w.T.fell(k, s);
  assert.deepEqual(b.cup().cup.game.out, [you]);
  w.T.over(key, w.opened[0].seats.map((s, k) => ({ seat: s.seat, place: k + 1 })));
  w.T.fell(key, b.cup().you);
  assert.equal(b.cup().cup.phase, "board");
  w.T.stop();
  w.st.close();
});

test("a game that takes longer than half an hour isn't called off while it's on: only once it's past its own time", async () => {
  const w = setup(), a = await w.page(), b = await w.page();
  a.op({ op: "new", games: 3 });
  b.op({ op: "join", code: a.cup().cup.code });
  a.op({ op: "start" });
  w.till(a, ["pick"]);
  (a.cup().cup.picker === a.cup().you ? a : b).op({ op: "pick", game: "golf" });
  w.T.begun(w.opened[0].key, 74 * 60_000);
  for (let k = 0; k < 74; k++) w.clock.advance(60_000), w.T.tick();
  assert.deepEqual([a.cup().cup.phase, w.opened.length], ["play", 1]);
  for (let k = 0; k < 2; k++) w.clock.advance(60_000), w.T.tick();
  assert.equal(a.cup().cup.phase, "pick");
  assert.match(a.said().at(-1), /ran too long/);
  w.T.stop();
  w.st.close();
});

/** `id` played through in a tournament, `way` picked: its results ({ seat: place }) and the room as it was while it was on. */
async function playThrough(id, way, { people = 2, npcs = 2, seed = 5, mins = PLAYS[id].mins, look = () => null } = {}) {
  const P = PLAYS[id], w = await sendTo(id, { people, npcs, way, seed }), go = run(w.game, P.extra), pages = [];
  for (const p of w.pages) pages.push(await gamePage(w, p, P));
  const R = [...w.game.rooms.values()].find((r) => r.code === w.code), done = () => w.C.phase !== "play";
  let seen = null;
  go(w.clock, 30_000, P.step, () => done() || (seen = look(R, w)));
  go(w.clock, mins * 60_000, P.step, done);
  assert.equal(w.C.phase, "board", `${id}: ${w.logs.slice(-3).join(" | ")}`);
  const r = w.C.results[0], at = Object.fromEntries(r.places.map((p) => [p.id, p.place]));
  w.T.stop();
  w.game.stop?.();
  w.st.close();
  return { at, r, seen, w, people: w.pages.map((p) => p.cup().you) };
}
/** Two sides of a tournament's players: one side's all first, the other's all behind them (or everyone level). */
function asSides(at, ids, side) {
  const two = [0, 1].map((k) => [...new Set(ids.filter((id) => side(id) === k).map((id) => at[id]))]);
  assert.deepEqual(two.map((t) => t.length), [1, 1], `each side one place: ${JSON.stringify(at)}`);
  assert.ok(two.flat().includes(1));
}

test("curling in a tournament: four a side, the two people against each other, the winning side's all first", async () => {
  const { at, seen, people, w } = await playThrough("skiing", { course: "curling" }, {
    mins: 14,
    look: (R) => { const four = R.race?.game?.sides; return four && { four: four.map((s) => s.length), ids: four.map((s) => s.map((p) => p.id)), who: { ...R.cup.who }, npcs: R.race.npcs.map((x) => [x.id, x.cast]) }; },
  });
  assert.deepEqual(seen.four, [4, 4]);
  const sideOfGame = (gid) => seen.ids.findIndex((l) => l.includes(gid));
  const seatSide = (seat) => {
    const npc = w.C.seats.find((s) => s.id === seat).npc;
    return sideOfGame(npc ? seen.npcs.find(([, cast]) => cast === npc)[0] : Number(Object.entries(seen.who).find(([, s]) => s === seat)[0]));
  };
  assert.notEqual(seatSide(people[0]), seatSide(people[1]), "never two people on one side against computer players");
  asSides(at, Object.keys(at).map(Number), seatSide);
});

test("the Colosseum's team fight in a tournament: three a side at least, everyone on the side they were given, places by side; a free-for-all by rounds won", async () => {
  const { at, seen } = await playThrough("colosseum", { mode: "teams", rounds: "1" }, {
    npcs: 3, mins: 6,
    look: (R) => R.match && ({ teams: [...R.match.fighters.values()].map((f) => [f.npc ?? f.id, f.team, Boolean(f.npc)]), sides: { ...R.cup.sides }, seats: R.cup.seats, who: { ...R.cup.who } }),
  });
  assert.deepEqual([0, 1].map((t) => seen.teams.filter(([, team]) => team === t).length), [3, 3], "five of theirs and one more");
  const team = (seat) => {
    const s = seen.seats.find((x) => x.seat === seat), key = s.npc ?? Number(Object.entries(seen.who).find(([, v]) => v === seat)[0]);
    return seen.teams.find(([k]) => k === key)[1];
  };
  for (const s of seen.seats) assert.equal(team(s.seat), seen.sides[s.seat]);
  asSides(at, seen.seats.map((s) => s.seat), team);
  const ffa = await playThrough("colosseum", { mode: "ffa", rounds: "1" }, { npcs: 2, mins: 6, look: (R) => R.match && [R.mode, R.rounds, R.match.fighters.size] });
  assert.deepEqual(ffa.seen, ["ffa", 1, 4]);
});

test("longer and shorter: a five-lap race, a one-minute skate and nine holes say how long they can take", async () => {
  const left = async (id, way) => {
    const P = PLAYS[id], w = await sendTo(id, { way }), go = run(w.game, P.extra);
    for (const p of w.pages) await gamePage(w, p, P);
    go(w.clock, CUPGAME.breathMs + 2000, P.step, () => w.C.game.ends);
    const ms = w.C.game.ends - w.clock();
    w.T.stop();
    w.game.stop?.();
    w.st.close();
    return ms / 60_000;
  };
  const [one, five, skate] = [await left("racing", { laps: "1" }), await left("racing", { laps: "5" }), await left("skate", { secs: "60" })];
  assert.ok(one > 4 && one < 6 && five > 12 && five < 14, `${one} ${five}`);
  assert.ok(skate > 0.9 && skate <= 1, `${skate}`);
});

test("arena team modes in a tournament: five a side always, the people split between them, its computer players by name, nobody twice", async () => {
  const spawned = [], make = (o) => createRoyale({ ...o, spawn: (spec) => { const x = { spec, on() {}, postMessage() {}, terminate() {} }; spawned.push(x); return x; } });
  const w = await sendTo("royale", { people: 2, npcs: 3, P: { make }, way: { mode: "tdm", map: "market" } });
  for (const p of w.pages) await gamePage(w, p, { t: true });
  for (let k = 0; k < 20; k++) w.clock.advance(250), w.game.tick();
  const { spec } = spawned[0], names = w.C.seats.filter((s) => s.npc).map((s) => s.name);
  assert.deepEqual([spec.mode, spec.map, spec.fill, spec.bots], ["tdm", "market", true, names]);
  const M = createArenaMatch({ ...spec, botNames: [names[1], "Ann", "Bo", "Cy", "Di", "Ed", names[0], "Flo", "Gus"] }), all = [...M.players.values()];
  assert.deepEqual([0, 1].map((t) => all.filter((p) => p.team === t).length), [5, 5]);
  const [x, y] = all.filter((p) => !p.bot);
  assert.notEqual(x.team, y.team);
  assert.deepEqual(all.filter((p) => p.bot).slice(0, 3).map((p) => [p.pid, p.name]), names.map((n, k) => [`bot${k}`, n]));
  assert.equal(new Set(all.map((p) => p.name)).size, 10, all.map((p) => p.name).join());
  w.T.stop();
  w.game.stop();
  w.st.close();
});

test("a battle royale in a tournament: each at the head of a team, called once one of them alone still stands, the last to fall before the first", async () => {
  const spawned = [], make = (o) => createRoyale({ ...o, spawn: (spec) => { const h = {}, x = { spec, on: (e, f) => (h[e] = f), emit: (e, m) => h[e]?.(m), postMessage() {}, terminate() {} }; spawned.push(x); return x; } });
  const w = await sendTo("royale", { people: 2, npcs: 2, P: { make }, way: { mode: "duo" } }), href = w.pages[0].cup().cup.game.href;
  assert.equal(w.pages[0].cup().cup.game.says, "Battle Royale Duo");
  const seed = Number(/^\/royale\?seed=(\d+)&party=[A-Z]{6}$/.exec(href)[1]);
  const pages = [];
  for (const p of w.pages) pages.push(await gamePage(w, p, { t: true }));
  for (let k = 0; k < 20; k++) w.clock.advance(250), w.game.tick();
  const { spec } = spawned[0];
  assert.deepEqual([spec.seed, spec.mode, spec.arena, spec.bots.length], [seed, "duo", undefined, 2], "the island their pages have up already");
  assert.ok(pages.every((p) => p.sent.some((m) => m.t === "start" && m.seed === seed && !m.arena)));
  assert.ok(w.C.game.ends - w.clock() > 29 * 60_000);
  const dir = (f) => JSON.parse(readFileSync(new URL(`../../public/models/meta/${f}`, import.meta.url), "utf8")), catalogue = catalogueOf(dir("manifest.json").landmarks, dir("rooms.json"), dir("royale-shells.json"));
  const names = [spec.bots[0], ...Array.from({ length: 110 }, (_, k) => `n${k}`)], M = createMatch({ ...spec, catalogue, botNames: names });
  assert.equal(M.all.length, 100);
  assert.equal(new Set(M.all.map((p) => p.name)).size, 100);
  const heads = [...spec.people.map((p) => M.players.get(p.pid)), M.players.get("bot0"), M.players.get("bot1")];
  assert.equal(new Set(heads.map((p) => p.team)).size, 4, "each leads their own");
  for (const p of heads) assert.equal(M.all.filter((q) => q.team === p.team).length, 2);
  // out one after another: a computer player, a person, a computer player; the last stands
  for (let k = 0; k < 30; k++) M.tick(1 / 30);
  const [x, y, p0, p1] = heads, fall = (p) => { M.hurt(p, 999, null, "test"); for (let k = 0; k < 30; k++) M.tick(1 / 30); };
  fall(p1);
  assert.equal(M.over, null);
  fall(x);
  assert.equal(M.over, null, "two still stand: a person and a computer player");
  fall(p0);
  assert.ok(M.over, "one left: it's called there");
  assert.deepEqual(M.over.cup.map((r) => [r.pid, r.place]), [[y.pid, 1], ["bot0", 2], [x.pid, 3], ["bot1", 4]]);
  const word = M.out(y.pid).find((m) => m.t === "you");
  assert.ok(word.won === 1 && word.place > 40, `first of theirs, still one of ${word.place} teams`);
  spawned[0].emit("message", { t: "over", over: M.over, at: M.t });
  const at = Object.fromEntries(w.C.results[0].places.map((p) => [p.id, p.place]));
  assert.deepEqual([...w.pages.map((p) => at[p.cup().you])].sort(), [1, 3]);
  // (its thread says who's out as it happens, in that order)
  assert.deepEqual(M.fallen, ["bot1", x.pid, "bot0"]);
  // everyone's people out: their computer players aren't waited for; one who left has no place
  const N = createMatch({ ...spec, catalogue, botNames: names });
  for (let k = 0; k < 30; k++) N.tick(1 / 30);
  N.input(spec.people[0].pid, { t: "leave" });
  N.hurt(N.players.get(spec.people[1].pid), 999, null, "test");
  N.tick(1 / 30);
  assert.deepEqual(N.over.cup.map((r) => [r.pid, r.place, Boolean(r.gone)]).slice(2), [[spec.people[0].pid, 3, true], [spec.people[1].pid, 3, false]]);
  w.T.stop();
  w.game.stop();
  w.st.close();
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
