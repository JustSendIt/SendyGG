// The results screen and the boards (public/js/results/: rank.js, games.js; each game's board query): every game's
// results put its winners first and the rest in the game's own order; a party's stakes are only ever what the diamond
// paid (an even split, the remainder to the first winner, or every stake back) and nothing while it's settling; and
// each board ranks each Send ID's true best from that game's own records, today, this week and all time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SPANS, celebrationOf, fmtWei, orderRows, spanOf, spanStart, stakesSummary } from "../../public/js/results/rank.js";
import { circuitSheet, colosseumSheet, fmtMs, golfSheet, racingSheet, skiingSheet, sportsSheet } from "../../public/js/results/games.js";
import { createColosseum } from "../colosseum.mjs";
import { createRacing } from "../racing.mjs";
import { createCircuit } from "../circuit.mjs";
import { createGolf } from "../golf.mjs";
import { createSports } from "../sports.mjs";
import { COURSE_VERSION } from "../../public/js/golf/course.js";
import { COURSES, COURSES_VERSION } from "../../public/js/racing/courses.js";
import { clockAt, store } from "./helpers.mjs";

const E18 = 10n ** 18n;

test("results: the winners first, then the rest by place; ties share a rank; the order given breaks the rest", () => {
  const rows = orderRows([
    { id: 1, place: 3 },
    { id: 2, place: 1, winner: true },
    { id: 3, place: 2 },
    { id: 4, place: 2 },
    { id: 5 },
  ]);
  assert.deepEqual(rows.map((r) => [r.id, r.rank]), [[2, 1], [3, 2], [4, 2], [1, 4], [5, 5]]);
  // a winning team: every winner ahead of every loser, whatever their places
  assert.deepEqual(orderRows([{ id: "a", place: 1 }, { id: "b", place: 2, winner: true }, { id: "c", place: 3, winner: true }]).map((r) => r.id), ["b", "c", "a"]);
});

test("stakes: the pot split evenly between the winners, the remainder to the first (as the diamond pays it); a tie, a refund; nothing claimed while it settles", () => {
  const stakers = [{ account: 1, name: "@a" }, { account: 2, name: "@b" }, { account: 3, name: "@c" }];
  const amount = String(10n * E18);
  const won = stakesSummary({ state: "settled", kind: "send", amount, stakers, winners: [2, 3] });
  assert.equal(won.pot, String(30n * E18));
  assert.deepEqual(won.paid.map((p) => [p.account, p.wei]), [[2, String(15n * E18)], [3, String(15n * E18)]]);
  assert.match(won.line, /^30 \$SEND: shared by 2 winners$/);
  // three into an odd pot: 10 wei each, two winners → 15 + 15; 3 × 7 wei to two → 11 (the remainder) + 10
  const odd = stakesSummary({ state: "settled", kind: "eth", amount: "7", stakers, winners: [1, 3] });
  assert.deepEqual(odd.paid.map((p) => p.wei), ["11", "10"]);
  assert.equal(BigInt(odd.paid[0].wei) + BigInt(odd.paid[1].wei), 21n, "every wei of the pot paid");
  // a tie: everyone a winner, each their stake back
  const tie = stakesSummary({ state: "settled", kind: "send", amount, stakers, winners: [1, 2, 3] });
  assert.ok(tie.paid.every((p) => p.wei === amount));
  assert.match(tie.line, /a draw/);
  const off = stakesSummary({ state: "refunded", kind: "send", amount, stakers, how: "everyone left the match" });
  assert.deepEqual(off.back.map((p) => p.wei), [amount, amount, amount]);
  assert.deepEqual(off.paid, []);
  const wait = stakesSummary({ state: "pending", kind: "send", amount, stakers, winners: [1] });
  assert.deepEqual([wait.paid, wait.back], [[], []], "nothing paid until the diamond has");
  assert.match(wait.line, /settling/);
  // Send Power (SendRH.com's, whole): the winners' share as the server worked it out, less the 1%; a tie, everyone's own back
  const pw = stakesSummary({ state: "settled", kind: "power", amount: "100", stakers, winners: [2], share: "297", tie: false });
  assert.deepEqual([pw.paid, pw.line], [[{ account: 2, name: "@b", wei: "297" }], "300 Send Power: all to the winner, less 1%"]);
  const even = stakesSummary({ state: "settled", kind: "power", amount: "100", stakers, winners: [1, 2, 3], share: "100", tie: true });
  assert.deepEqual([even.paid.map((p) => p.wei), /everyone's own back/.test(even.line)], [["100", "100", "100"], true]);
  assert.match(stakesSummary({ state: "pending", kind: "power", amount: "1000", stakers, winners: [1] }).line, /^3,000 Send Power: settling on SendRH\.com/);
  assert.equal(stakesSummary(null), null);
  assert.equal(fmtWei(String(15n * E18 + E18 / 2n)), "15.5");
});

test("results: each game's order: the Colosseum by rounds, then KOs; a race by its finish; the Sky Circuit's NPC by its pace", () => {
  const res = {
    winner: "f2",
    mode: "ffa",
    rounds: 3,
    line: "@b wins 2–1",
    table: [
      { id: 1, side: "f1", name: "@a", team: 0, wins: 1, kos: 3, downs: 2, dmg: 400, gone: false, xp: 20 },
      { id: 2, side: "f2", name: "@b", team: 0, wins: 2, kos: 2, downs: 1, dmg: 380, gone: false, xp: 50 },
      { id: 3, side: "f3", name: "@c", team: 0, wins: 0, kos: 0, downs: 3, dmg: 90, gone: true, xp: 0 },
    ],
  };
  const co = colosseumSheet(res, { you: 1 });
  assert.deepEqual(orderRows(co.rows).map((r) => [r.name, r.winner, r.main]), [["@b", true, "2 rounds"], ["@a", false, "1 round"], ["@c", false, "0 rounds"]]);
  assert.equal(co.title, "Not this time");
  assert.match(co.rows.find((r) => r.name === "@c").detail, /left the fight/);
  assert.equal(co.rows.find((r) => r.name === "@b").xp, 50);

  const last = {
    laps: 2,
    winner: 7,
    rows: [
      { id: 7, name: "@x", place: 1, result: { ms: 125_400, best: 61_000, splits: [64_400, 61_000] }, xp: 16 },
      { id: -1, name: "Zed", place: 2, result: { ms: 130_000, best: 64_000 }, npc: true },
      { id: 9, name: "@y", place: 3, result: { dnf: "left" } },
    ],
  };
  const rc = racingSheet(last, { you: 9 });
  assert.deepEqual(orderRows(rc.rows).map((r) => [r.name, r.main]), [["@x", "2:05.400"], ["Zed", "2:10.000"], ["@y", "DNF"]]);
  assert.match(rc.rows[0].detail, /laps 1:04.400 · 1:01.000/);
  assert.equal(rc.title, "Didn't finish");
  // Send Skiing: one run each, its missed gates and their penalty said in words
  const sk = skiingSheet({ gates: 14, winner: 7, rows: [{ id: 7, name: "@x", place: 1, result: { ms: 41_250, missed: 0 }, xp: 12 }, { id: -1, name: "Zed", place: 2, result: { ms: 45_000, missed: 2 }, npc: true }, { id: 9, name: "@y", place: 3, result: { dnf: "left" } }] }, { you: 7, courseName: "Bunny Send" });
  assert.deepEqual(orderRows(sk.rows).map((r) => [r.name, r.main]), [["@x", "41.250"], ["Zed", "45.000"], ["@y", "DNF"]]);
  assert.deepEqual([sk.title, sk.sub, sk.rows[0].detail], ["You win! 🏆", "Bunny Send · 14 gates", "every gate made"]);
  assert.match(sk.rows[1].detail, /^2 gates missed \(\+4 s\)/);
  // a ski jump: its points, and under them the distance, the style and the telemark
  const sj = skiingSheet({ event: "park", winner: 7, rows: [{ id: 7, name: "@x", place: 1, result: { score: 118, ms: 19_000, d: 92.5, style: 53, tele: true, tricks: 1, best: "92.5 m" } }, { id: -1, name: "Zed", place: 2, npc: true, result: { score: 61, ms: 19_500, d: 70, style: 41, tele: false, tricks: 1, best: "70 m" } }] }, { you: 7, courseName: "Send Ski Jump" });
  assert.deepEqual([sj.emoji, sj.sub, sj.rows[0].main, sj.rows[0].detail, sj.rows[1].detail], ["🦅", "Send Ski Jump · the best jump takes it", "118 pts", "92.5 m · style 53 of 60 · telemark", "70 m · style 41 of 60"]);
  // an ice track: each run's time, and under it the top speed
  const sl = skiingSheet({ gates: 0, sled: "luge", winner: -1, rows: [{ id: -1, name: "Zed", place: 1, npc: true, result: { ms: 48_600, missed: 0, top: 33.4 } }, { id: 7, name: "@x", place: 2, result: { ms: 50_120, missed: 0, top: 31.1 } }] }, { you: 7, courseName: "Send Luge" });
  assert.deepEqual([sl.emoji, sl.title, sl.sub, sl.rows[0].main, sl.rows[0].detail, sl.rows[1].detail], ["🛷", "You finished 2nd", "Send Luge · the quickest run takes it", "48.600", "top speed 120 km/h", "top speed 112 km/h"]);

  // (an ice oval: laps, everyone at once)
  const ic = skiingSheet({ gates: 0, rink: 5, winner: 7, rows: [{ id: 7, name: "@x", place: 1, result: { ms: 46_800, missed: 0, top: 13.2 } }, { id: -1, name: "Zed", place: 2, npc: true, result: { ms: 48_100, missed: 0, top: 12.9 } }] }, { you: 7, courseName: "Send Short Track" });
  assert.deepEqual([ic.emoji, ic.title, ic.sub, ic.rows[0].main, ic.rows[0].detail], ["⛸️", "You win! 🏆", "Send Short Track · 5 laps", "46.800", "top speed 48 km/h"]);
  // (snow cross: laps too, under the machine's own mark)
  const sx = (motor, courseName) => skiingSheet({ gates: 0, rink: 4, motor, winner: -1, rows: [{ id: -1, name: "Zed", place: 1, npc: true, result: { ms: 66_900, missed: 0, top: 26.6 } }, { id: 7, name: "@x", place: 2, result: { ms: 71_250, missed: 0, top: 25 } }] }, { you: 7, courseName });
  const sc = sx("sled", "Send Snow Cross"), sb = sx("bike", "Send Snow Bike Cross");
  assert.deepEqual([sc.emoji, sc.title, sc.sub, sc.rows[1].main, sc.rows[1].detail], ["🏁", "You finished 2nd", "Send Snow Cross · 4 laps", "1:11.250", "top speed 90 km/h"]);
  assert.deepEqual([sb.emoji, sb.sub], ["🏍️", "Send Snow Bike Cross · 4 laps"]);

  // (curling: the side that scored, all four of them, then the other; each one's own best stone beside it)
  const cRow = (id, place, side, score, cm) => ({ id, name: `#${id}`, place, npc: id < 0, result: { score, side, ms: 250_000, tricks: 1, best: "", ...(cm == null ? {} : { cm }) } });
  const cu = (curl, you) => skiingSheet({ event: "park", curl, winner: -1, rows: [cRow(-1, 1, 1, 2, 16), cRow(9, 1, 1, 2), cRow(7, 2, 0, 0, 40), { id: 8, name: "#8", place: 5, result: { dnf: "left" } }] }, { you, courseName: "Send Curling", sides: [{ name: "Green", tone: "#0f0" }, { name: "White", tone: "#fff" }] });
  const lost = cu({ side: 1, n: 2 }, 7), won = cu({ side: 1, n: 2 }, 9), none = cu({ side: null, n: 0 }, 7);
  assert.deepEqual([lost.emoji, lost.title, lost.sub, lost.rows.map((x) => x.winner), lost.rows.map((x) => x.main), lost.rows.map((x) => x.detail)], ["🥌", "Not this time", "Send Curling · White 2 – 0 Green", [true, true, false, false], ["2 points", "2 points", "0 points", "—"], ["White · best stone 16 cm from the button", "White", "Green · best stone 40 cm from the button", "left the game"]]);
  assert.deepEqual([won.title, none.title, none.rows.some((x) => x.winner), none.sub], ["You win! 🏆", "A draw", false, "Send Curling · nobody's stone in the house"]);

  const ci = circuitSheet({ laps: 3, racers: [{ id: 4, name: "@p", place: 1, ms: 150_000, laps: [52_000, 49_000, 49_000], xp: 24 }, { id: -2, name: "Bot", place: 2, ms: 152_000, est: true, npc: true }, { id: 5, name: "@q", place: 3, dnf: "did not finish" }] }, { you: 4 });
  assert.deepEqual(ci.rows.map((r) => [r.name, r.winner, r.main]), [["@p", true, "2:30.000"], ["Bot", false, "~2:32.000"], ["@q", false, "DNF"]]);
  assert.equal(ci.title, "You win! 🏆");
  assert.equal(fmtMs(59_999), "59.999");
});

test("results: golf by fewest strokes (ties share a place); a sport's winning side first, a bowler by their own game", () => {
  const gv = { standings: [{ id: 1, name: "@a", par: 3, strokes: 75, thru: 18, done: true }, { id: 2, name: "@b", par: 1, strokes: 73, thru: 18, done: true }, { id: 3, name: "@c", par: 1, strokes: 73, thru: 18, done: true }], result: { done: true, winners: [2, 3] } };
  const g = golfSheet(gv, { you: 1 });
  assert.deepEqual(orderRows(g.rows).map((r) => [r.name, r.winner, r.rank]), [["@b", true, 1], ["@c", true, 1], ["@a", false, 3]]);
  assert.equal(g.rows.find((r) => r.name === "@b").main, "73 (+1)");
  const over = {
    res: { winner: 1, score: [380, 402], line: "380–402" },
    players: [
      { id: 1, name: "@h1", side: 0, score: 201 },
      { id: 2, name: "@h2", side: 0, score: 179 },
      { id: 3, name: "@a1", side: 1, score: 189, xp: 25 },
      { id: 4, name: "@a2", side: 1, score: 213, xp: 25 },
    ],
  };
  const s = sportsSheet(over, { you: 3 });
  assert.deepEqual(orderRows(s.rows).map((r) => r.name), ["@a2", "@a1", "@h1", "@h2"]);
  assert.equal(s.title, "You win! 🏆");
});

test("results: Sendy celebrates your own result once for every game: a win and a real podium are cut scenes, the rest a small good game, a spectator or a DNF nothing", () => {
  // a sport: the winning side's players win; the losers get a good game, never a podium (their places aren't a finish)
  const over = { res: { winner: 1, score: [1, 3], line: "1–3" }, players: [{ id: 1, name: "@h1", side: 0 }, { id: 2, name: "@h2", side: 0 }, { id: 3, name: "@a1", side: 1 }, { id: 4, name: "@a2", side: 1 }] };
  const won = celebrationOf(sportsSheet(over, { you: 3, sportName: "Soccer" }));
  assert.deepEqual([won.kind, won.tier, won.title, won.sub], ["win", "big", "You win!", "Soccer · 1–3"]);
  assert.deepEqual(celebrationOf(sportsSheet(over, { you: 1 })), { kind: "nice", tier: "small", title: "Good game!", sub: "" });
  assert.equal(celebrationOf(sportsSheet(over, { you: 99 })), null, "a spectator");
  assert.equal(celebrationOf(sportsSheet({ res: { winner: -1, line: "2–2" }, players: over.players }, { you: 1 })).tier, "small", "a draw");
  // a race: first wins, second and third of a field stand on the podium, fourth gets a good game, a DNF nothing
  const last = { winner: 7, laps: 3, rows: [7, 8, 9, 10].map((id, i) => ({ id, name: `@r${id}`, place: i + 1, result: { ms: 60_000 + i * 900, best: 20_000 } })) };
  last.rows.push({ id: 11, name: "@out", place: 5, result: { dnf: "left" } });
  assert.equal(celebrationOf(racingSheet(last, { you: 7 })).kind, "win");
  assert.deepEqual(["kind", "tier", "title", "place"].map((k) => celebrationOf(racingSheet(last, { you: 8 }))[k]), ["podium", "big", "2nd place!", 2]);
  assert.deepEqual(["kind", "place"].map((k) => celebrationOf(racingSheet(last, { you: 9 }))[k]), ["podium", 3]);
  assert.equal(celebrationOf(racingSheet(last, { you: 10 })).kind, "nice");
  assert.equal(celebrationOf(racingSheet(last, { you: 11 })), null, "didn't finish");
  // two racers: second of two is not a podium
  assert.equal(celebrationOf(racingSheet({ ...last, rows: last.rows.slice(0, 2) }, { you: 8 })).kind, "nice");
  assert.equal(celebrationOf(circuitSheet({ laps: 2, racers: [{ id: 1, name: "@a", place: 1, ms: 9 }, { id: 2, name: "@b", place: 2, ms: 10 }, { id: 3, name: "@c", place: 3, ms: 11 }] }, { you: 3 })).place, 3);
  // golf: a round alone is a finish; in a party the fewest strokes win and third of three is on the podium
  const solo = celebrationOf(golfSheet({ standings: [{ id: 1, name: "@a", par: 2, strokes: 74, thru: 18, done: true }], result: { winners: [1] } }, { you: 1 }));
  assert.deepEqual([solo.kind, solo.tier, solo.title], ["finish", "big", "Round done!"]);
  const party = { standings: [{ id: 1, name: "@a", par: 3, strokes: 75, thru: 18, done: true }, { id: 2, name: "@b", par: 1, strokes: 73, thru: 18, done: true }, { id: 3, name: "@c", par: 2, strokes: 74, thru: 18, done: true }], result: { winners: [2] } };
  assert.equal(celebrationOf(golfSheet(party, { you: 2 })).kind, "win");
  assert.deepEqual(["kind", "place"].map((k) => celebrationOf(golfSheet(party, { you: 1 }))[k]), ["podium", 3]);
  // the Colosseum: its winners win, the rest a good game
  const res = { mode: "duel", winner: 0, line: "@a wins", rounds: 3, table: [{ id: 1, name: "@a", side: 0, wins: 2, kos: 2, downs: 1, dmg: 80 }, { id: 2, name: "@b", side: 1, wins: 1, kos: 1, downs: 2, dmg: 60 }] };
  assert.equal(celebrationOf(colosseumSheet(res, { you: 1 })).kind, "win");
  assert.equal(celebrationOf(colosseumSheet(res, { you: 2 })).kind, "nice");
  assert.equal(celebrationOf({}), null);
  // the sheet calls it once, through the kit, and can be told not to
  const sheet = readFileSync(new URL("../../public/js/results/sheet.js", import.meta.url), "utf8");
  assert.equal(sheet.match(/celebrate\(cel\)/g).length, 1);
  assert.match(sheet, /const cel = cheer \? celebrationOf\(\{ rows, sub, order, solo \}\) : null;/);
});

test("boards: spans start at midnight UTC today and Monday's midnight UTC this week", () => {
  const thu = Date.UTC(2026, 11, 3, 15, 30); // a Thursday
  assert.equal(spanStart("today", thu), Date.UTC(2026, 11, 3));
  assert.equal(spanStart("week", thu), Date.UTC(2026, 10, 30)); // Monday 30 November
  assert.equal(spanStart("week", Date.UTC(2026, 10, 30, 0, 0, 1)), Date.UTC(2026, 10, 30));
  assert.equal(spanStart("week", Date.UTC(2026, 11, 6, 23)), Date.UTC(2026, 10, 30)); // Sunday: still that week
  assert.equal(spanStart("all", thu), 0);
  assert.deepEqual(SPANS.map((s) => s.id), ["today", "week", "all"]);
  assert.equal(spanOf("week"), "week");
  assert.equal(spanOf("drop table"), "all");
});

test("boards: the Colosseum ranks party wins (then KOs) per span from its own fights", () => {
  const clock = clockAt(Date.UTC(2026, 11, 3, 12)), st = store(clock);
  try {
    const co = createColosseum({ db: st.db, clock });
    const fight = st.db.prepare("INSERT INTO colosseum_fights (account, won, kos, downs, dmg, mode, rounds, at) VALUES (?, ?, ?, ?, 0, 'duel', 1, ?)");
    const now = clock(), lastWeek = now - 6 * 86_400_000;
    fight.run(1, 1, 2, 0, now);
    fight.run(2, 0, 0, 2, now);
    fight.run(2, 1, 3, 0, lastWeek);
    fight.run(2, 1, 1, 0, lastWeek);
    fight.run(3, 1, 3, 0, now - 3_600_000); // (earlier today)
    assert.deepEqual(co.board(0, "today").board.map((r) => [r.account, r.won, r.kos]), [[3, 1, 3], [1, 1, 2], [2, 0, 0]]);
    assert.deepEqual(co.board(0, "all").board.map((r) => [r.account, r.won, r.played]), [[2, 2, 3], [3, 1, 1], [1, 1, 1]]);
    assert.deepEqual({ ...co.board(2, "today").mine }, { played: 1, won: 0, kos: 0, downs: 2 });
    assert.equal(co.board(4, "all").mine, null, "nobody's record for one who never fought");
  } finally {
    st.close();
  }
});

test("boards: Send Racing ranks each Send ID's best lap on a course, this version only, a tie to the one set first", () => {
  const clock = clockAt(Date.UTC(2026, 11, 3, 12)), st = store(clock);
  try {
    const rc = createRacing({ db: st.db, clock });
    const K = COURSES[0].id, lap = st.db.prepare("INSERT INTO racing_laps (account, course, version, car, ms, at) VALUES (?, ?, ?, 'nightfall', ?, ?)");
    const now = clock();
    lap.run(1, K, COURSES_VERSION, 61_000, now - 5000);
    lap.run(1, K, COURSES_VERSION, 59_000, now - 4000);
    lap.run(2, K, COURSES_VERSION, 59_000, now - 9000); // (the same time, set first)
    lap.run(3, K, COURSES_VERSION - 1, 40_000, now); // (an older course: not on this board)
    lap.run(4, K, COURSES_VERSION, 58_000, now - 9 * 86_400_000); // (last week)
    const board = (span) => rc.boards(0, span).courses.find((c) => c.id === K).board.map((r) => [r.account, r.ms]);
    assert.deepEqual(board("all"), [[4, 58_000], [2, 59_000], [1, 59_000]]);
    assert.deepEqual(board("today"), [[2, 59_000], [1, 59_000]]);
  } finally {
    st.close();
  }
});

test("boards: the Sky Circuit's fastest laps, all time, this week and today, a tie to the one set first", () => {
  const clock = clockAt(Date.UTC(2026, 11, 3, 12)), st = store(clock);
  try {
    const ci = createCircuit({ db: st.db, clock });
    const lap = st.db.prepare("INSERT INTO circuit_laps (account, car, ms, sectors, race, day, at) VALUES (?, 'longsend', ?, '[]', NULL, ?, ?)");
    const day = (t) => new Date(t).toISOString().slice(0, 10), now = clock(), mon = Date.UTC(2026, 10, 30, 9), prevWeek = Date.UTC(2026, 10, 27);
    lap.run(1, 48_000, day(now), now - 1000);
    lap.run(2, 48_000, day(now), now - 2000);
    lap.run(3, 47_000, day(mon), mon);
    lap.run(4, 46_000, day(prevWeek), prevWeek);
    const b = ci.board();
    assert.deepEqual(b.all.map((r) => r.account), [4, 3, 2, 1]);
    assert.deepEqual(b.week.map((r) => r.account), [3, 2, 1]);
    assert.deepEqual(b.today.map((r) => r.account), [2, 1]);
  } finally {
    st.close();
  }
});

test("boards: golf's best full 18 per Send ID; a tie goes to the best round's own end, not the account's first round", () => {
  const clock = clockAt(Date.UTC(2026, 11, 3, 12)), st = store(clock);
  try {
    const golf = createGolf({ db: st.db, clock });
    const ins = st.db.prepare("INSERT INTO golf_rounds (token, account, name, caddy, bag, version, hole, strokes, scores, ball, winds, state, total, started, updated, ended, holes, team) VALUES ('t', ?, ?, 'c', '[]', ?, 17, 0, '[]', '{}', '[]', ?, ?, ?, ?, ?, ?, NULL)");
    const H = 3_600_000, t0 = clock() - 10 * H;
    ins.run(1, "@a", COURSE_VERSION, 1, 90, t0, t0, t0, 18); // @a: an early 90…
    ins.run(1, "@a", COURSE_VERSION, 1, 80, t0, t0, t0 + 5 * H, 18); // …and a later 80
    ins.run(2, "@b", COURSE_VERSION, 1, 80, t0, t0, t0 + 2 * H, 18); // @b: an 80 before @a's
    ins.run(3, "@c", COURSE_VERSION, 0, null, t0, t0, null, 18); // still out there
    ins.run(4, "@d", COURSE_VERSION, 1, 70, t0, t0, t0, 9); // the front 9 only
    ins.run(0, "Guest", COURSE_VERSION, 1, 60, t0, t0, t0, 18); // a guest
    ins.run(5, "@e", COURSE_VERSION - 1, 1, 65, t0, t0, t0, 18); // an older course
    ins.run(6, "@f", COURSE_VERSION, 2, 50, t0, t0, t0, 18); // left
    assert.deepEqual(golf.board("all").map((r) => [r.account, r.best, r.rounds]), [[2, 80, 1], [1, 80, 2]]);
    assert.deepEqual(golf.board("today").map((r) => r.account), [2, 1]);
  } finally {
    st.close();
  }
});

test("boards: a sport's most wins and bowling's best single game, from matches played to their end, Send IDs only", () => {
  const clock = clockAt(Date.UTC(2026, 11, 3, 12)), st = store(clock);
  try {
    const sp = createSports({ db: st.db, clock });
    const match = st.db.prepare("INSERT INTO sport_matches (field, sport, size, level, started, ended, winner, humans) VALUES ('ABCD', ?, 1, 'pro', ?, ?, ?, 2)");
    const player = st.db.prepare("INSERT INTO sport_players (match, account, side, score) VALUES (?, ?, ?, ?)");
    const now = clock(), m = (sport, ended, winner) => Number(match.run(sport, now - 9e6, ended, winner).lastInsertRowid);
    let id = m("hoops", now - 1000, 0);
    player.run(id, 1, 0, null), player.run(id, 2, 1, null);
    id = m("hoops", now - 2000, 1);
    player.run(id, 1, 0, null), player.run(id, 2, 1, null);
    id = m("hoops", null, null); // never finished: nobody's
    player.run(id, 2, 1, null);
    id = m("hoops", now - 3000, 0);
    player.run(id, 3, 0, null);
    assert.deepEqual(sp.board(0, "all").boards.hoops.map((r) => [r.account, r.won, r.played]), [[3, 1, 1], [1, 1, 2], [2, 1, 2]]);
    id = m("bowling", now - 5000, 0);
    player.run(id, 1, 0, 212), player.run(id, 2, 1, 189);
    id = m("bowling", now - 4000, 1);
    player.run(id, 2, 1, 212), player.run(id, 1, 0, 150);
    id = m("bowling", null, null); // abandoned mid-game: its 279 isn't a game
    player.run(id, 3, 0, 279);
    assert.deepEqual(sp.board(0, "all").boards.bowling.map((r) => [r.account, r.best, r.played]), [[1, 212, 2], [2, 212, 2]]);
  } finally {
    st.close();
  }
});
