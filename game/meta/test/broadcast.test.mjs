// The TV coverage every game shares (public/js/engine/broadcast.js): the score bug's model for each sport from its
// own rules' snapshot, the commentator's lines, the replay tape, the walk-out card's model, the camera's blend, how far
// behind the snapshots the match is drawn, and the house rules its stylesheet has to keep.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { bugOf, callFor, createTape, delayFor, fmtClock, golfCall, lineUpOf, raceCall, sweepK } from "../../public/js/engine/broadcast.js";
import { RULES, SPORT_IDS } from "../../public/js/meta/sports/rules/index.js";
import { TICK } from "../../public/js/meta/sports/core.js";
import { SPORTS } from "../sports.mjs";

const read = (f) => fs.readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");

test("broadcast: every sport's own snapshot gives a score bug: two sides, the score, and its clock or period", () => {
  for (const sport of SPORT_IDS) {
    const R = RULES[sport], S = R.create({ size: R.SPORT.sizes?.[0] ?? 1, level: "pro", seed: 7, humans: [] });
    for (let i = 0; i < 90; i++) R.step(S, {}, TICK);
    const snap = JSON.parse(JSON.stringify(R.snap(S))), roster = S.ath.map((a) => ({ name: a.name ?? "NPC", side: a.side }));
    const m = bugOf(sport, snap, { names: ["Home", "Away"], roster });
    assert.ok(m, sport);
    assert.equal(m.sides.length, 2, sport);
    for (const s of m.sides) assert.match(s.score, /^\d+$/, `${sport}: ${s.score}`);
    assert.ok(m.period, `${sport}: no period line`);
    assert.ok(m.clock === "" || /^\d+:\d\d$/.test(m.clock), `${sport}: ${m.clock}`);
    assert.ok(m.chips.every((c) => typeof c === "string" && c.length && !/undefined|NaN|null/.test(c)), `${sport}: ${m.chips}`);
    assert.doesNotMatch(JSON.stringify(m), /undefined|NaN/, sport);
  }
  assert.equal(bugOf("soccer", null), null);
  assert.equal(bugOf("soccer", {}), null);
});

test("broadcast: the bug reads each sport the way its scoreboard does", () => {
  assert.equal(fmtClock(185), "3:05");
  assert.equal(fmtClock(-2), "0:00");
  const soccer = bugOf("soccer", { sc: [2, 1], c: 185, p: 2 });
  assert.deepEqual([soccer.clock, soccer.period, soccer.sides.map((s) => s.score)], ["3:05", "2nd half", ["2", "1"]]);
  assert.equal(bugOf("soccer", { sc: [1, 1], c: 60, p: 3 }).period, "Extra time");
  assert.equal(bugOf("hockey", { sc: [1, 1], c: 0, p: 4, so: [] }).period, "Shootout");
  assert.equal(bugOf("hockey", { sc: [0, 0], c: 99, p: 3 }).period, "3rd period");
  const hoops = bugOf("hoops", { sc: [40, 38], c: 12, p: 4, ph: "play", sh: 9, o: 1 }, { roster: [{ side: 0 }, { side: 1 }] });
  assert.deepEqual([hoops.period, hoops.chips, hoops.sides.map((s) => s.on)], ["4th quarter", ["Shot clock 9"], [false, true]]);
  const fb = bugOf("football", { sc: [7, 3], c: 61, p: 2, o: 0, msg: "2nd & 7 at the 34" });
  assert.deepEqual([fb.clock, fb.period, fb.chips, fb.sides[0].on], ["1:01", "2nd quarter", ["2nd & 7 at the 34"], true]);
  const ball = bugOf("slugger", { sc: [3, 2], inn: 3, top: false, outs: 2, cnt: [3, 2], bases: [1, 0, 1] });
  assert.deepEqual([ball.period, ball.chips, ball.bases, ball.sides.map((s) => s.on)], ["Bottom of the 3rd", ["3–2", "2 out"], [true, false, true], [true, false]]); // (the home side bats last)
  const tennis = bugOf("tennis", { sc: [3, 2], pt: [3, 1], tb: false, srv: 1, f: 1 });
  assert.deepEqual([tennis.sides.map((s) => s.sub), tennis.period, tennis.chips, tennis.sides[1].on], [["40", "15"], "Games", ["Second serve"], true]);
  assert.equal(bugOf("tennis", { sc: [3, 3], pt: [3, 3], tb: false, srv: 0 }).period, "Deciding point");
  assert.deepEqual(bugOf("tennis", { sc: [4, 4], pt: [5, 4], tb: true, srv: 0 }).sides.map((s) => s.sub), ["5", "4"]);
  const bowl = bugOf("bowling", { sc: [87, 64], fr: 4, turn: 1, n: 1 }, { roster: [{ name: "Ada", side: 0 }, { name: "Bo", side: 1 }] });
  assert.deepEqual([bowl.period, bowl.chips, bowl.sides.map((s) => s.on)], ["Frame 5 of 10", ["Bo: ball 2"], [false, true]]);
  assert.equal(bugOf("putt", { sc: [4, 5], hole: 2, holes: 9 }).period, "Hole 3 of 9");
  assert.equal(bugOf("volley", { sc: [14, 13], srv: 0 }).sides[0].on, true);
});

test("broadcast: the commentator has a line for the plays between the big ones, from your seat, and none for the big ones", () => {
  assert.equal(callFor("soccer", { e: "save" }, { ours: true }, 0).text, "What a save!");
  assert.equal(callFor("soccer", { e: "save" }, { ours: true }, 1).text, "Kept out!");
  assert.deepEqual(callFor("soccer", { e: "save" }, { ours: false }, 0), { text: "Saved by the keeper", tone: "" });
  assert.equal(callFor("hoops", { e: "rim" }, { ours: null }, 2).text, "So close!");
  // the moments that fill the screen themselves (the page's call, Sendy's cut scene) get no second line
  for (const e of ["goal", "strike", "homer", "td", "score", "point", "over", "whistle", "pass", "shot"]) assert.equal(callFor("soccer", { e }, { ours: true }), null, e);
  // a word that means something else in another sport is not said there
  assert.equal(callFor("soccer", { e: "out" }), null);
  assert.equal(callFor("bowling", { e: "foul" }), null);
  assert.ok(callFor("slugger", { e: "out" }));
  assert.equal(callFor("soccer", null), null);
  // every line is short enough for the strip and says nothing of a real league, team or player
  for (const n of [0, 1, 2, 3]) for (const e of ["save", "block", "steal", "int", "sack", "first", "fumble", "rim", "airball", "board", "post", "walk", "out", "thrownOut", "swingMiss", "foul", "fault", "tiebreak", "split", "gutter", "spike", "crossover", "period", "overtime", "shootout", "safety", "turnover", "incomplete", "punt"])
    for (const ours of [true, false, null]) {
      const c = callFor("slugger", { e }, { ours }, n);
      if (c) assert.ok(c.text.length <= 34 && ["", "good", "bad"].includes(c.tone), `${e}: ${c.text}`);
    }
});

test("broadcast: the tape keeps the last seconds and cuts a replay from them", () => {
  const tape = createTape({ seconds: 4 });
  assert.equal(tape.clip(3000), null);
  for (let i = 0; i <= 300; i++) tape.push({ n: i }, i * 33);
  assert.ok(tape.size() <= 4000 / 33 + 3, "older snapshots are dropped");
  const clip = tape.clip(3000, 200);
  assert.ok(clip.length > 60);
  assert.ok(clip.at(-1).at <= 300 * 33 - 200 && clip[0].at >= 300 * 33 - 3000);
  assert.ok(clip.every((x, i) => !i || x.at > clip[i - 1].at), "oldest first");
  tape.clear();
  assert.equal(tape.clip(3000), null);
});

test("broadcast: the walk-out card lists each side, people first and you on top, and never a wall of names", () => {
  const roster = [
    { name: "Keeper Kay", side: 0 }, { name: "Nico", side: 0 }, { name: "Addy", side: 0, human: true }, { name: "Fren", side: 0, human: true },
    ...Array.from({ length: 9 }, (_, i) => ({ name: `Rival ${i + 1}`, side: 1 })),
  ];
  const m = lineUpOf({ emoji: "⚽", title: "Soccer", roster, you: 2, max: 6 });
  assert.deepEqual(m.sides[0].players.map((p) => p.name), ["Addy", "Fren", "Keeper Kay", "Nico"]);
  assert.deepEqual([m.sides[0].players[0].you, m.sides[0].players[1].human, m.sides[0].more], [true, true, 0]);
  assert.deepEqual([m.sides[1].players.length, m.sides[1].more, m.sides[1].name], [6, 3, "Away"]);
  // a game of one side (a race's grid, a golf party) shows that side alone
  assert.equal(lineUpOf({ roster: [{ name: "A", side: 0 }] }).sides.length, 1);
});

test("broadcast: the camera's opening move is eased both ends; the match is drawn one snapshot gap behind", () => {
  assert.equal(sweepK(-1), 0);
  assert.equal(sweepK(0.5), 0.5);
  assert.equal(sweepK(3), 1);
  assert.ok(sweepK(0.1) < 0.1 && sweepK(0.9) > 0.9);
  // the server sends a snapshot of every 30 Hz step, so a press is drawn within about a tenth of a second:
  // a step's wait (33 ms) + one gap behind (39 ms) + a frame (17 ms)
  assert.equal(SPORTS.snapEvery, 1);
  const gap = SPORTS.snapEvery * TICK * 1000;
  assert.ok(delayFor(gap) <= 40 && delayFor(gap) > gap, String(delayFor(gap)));
  assert.ok(TICK * 1000 + delayFor(gap) + 17 <= 100);
  // an older server's 15 a second, or a slow link, is drawn further behind instead of stuttering; never absurdly far
  assert.ok(delayFor(66.7) >= 70 && delayFor(66.7) <= 76);
  assert.equal(delayFor(400), 90);
  assert.equal(delayFor(NaN), 72);
  // and the view asks for it (not a fixed number of its own)
  assert.match(read("js/meta/sports/view.js"), /now - delayFor\(D\.peak\)/);
});

test("broadcast: the stylesheet keeps the house rules, and the script takes no press from the game", () => {
  const css = read("css/broadcast.css"), js = read("js/engine/broadcast.js");
  for (const m of css.matchAll(/font-size:\s*([^;]+);/g)) assert.match(m[1], /^max\(var\(--text-floor, 14px\), /, m[0]);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /#ff2bd6|pink|magenta/i, "pink is not used");
  assert.doesNotMatch(js, /preventDefault|stopPropagation|stopImmediatePropagation/, "a key that skips a card still reaches the game");
  assert.doesNotMatch(js, /^import /m, "it imports no page's code");
  // the cards that sit over the game take no pointer but the controls card's own button
  for (const cls of [".bc-lineup", ".bc-call", ".bc-replay"]) assert.match(css, new RegExp(`\\${cls} \\{[^}]*pointer-events: none`), cls);
});

test("golf's commentator: where the shot came to rest, how far is left; quiet when the big words say it", () => {
  assert.deepEqual(golfCall({ lie: "green", toPin: 2.4, from: "fairway" }), { text: "Stone dead: 2.4 m away!", tone: "good" });
  assert.equal(golfCall({ lie: "green", toPin: 6, from: "rough" }, 1).text, "A good look from 6.0 m");
  assert.equal(golfCall({ lie: "green", toPin: 14.6, from: "fairway" }).text, "Finds the green, 15 m to go");
  assert.equal(golfCall({ lie: "fairway", from: "tee", carry: 241.3 }).text, "Bombed it: 241 m down the middle!");
  assert.deepEqual(golfCall({ lie: "fairway", from: "tee", carry: 180 }, 1), { text: "Down the middle", tone: "good" });
  assert.equal(golfCall({ lie: "first", from: "rough", carry: 120 }).text, "Back in play");
  assert.deepEqual(golfCall({ lie: "bunker", from: "fairway" }, 2), { text: "On the beach", tone: "bad" });
  assert.equal(golfCall({ lie: "deep" }).tone, "bad");
  assert.equal(golfCall({ lie: "rough" }).text, "In the rough");
  // a putt that stayed out: a line only for the tap-in
  assert.equal(golfCall({ lie: "green", toPin: 3, from: "green" }), null);
  assert.equal(golfCall({ lie: "green", toPin: 0.4, from: "green" }).text, "A tap-in left");
  assert.equal(golfCall({ lie: "fringe", from: "green" }), null);
  // the page's own big words cover these
  for (const lie of ["cup", "water", "ob", "tee", "", undefined]) assert.equal(golfCall({ lie, toPin: 5, from: "fairway" }), null, String(lie));
  // no line is gendered or names a real player, tour or network
  for (const lie of ["green", "fringe", "bunker", "deep", "rough", "fairway"]) for (let n = 0; n < 3; n++) for (const from of ["tee", "fairway", "green"]) assert.doesNotMatch(golfCall({ lie, toPin: 5, from, carry: 250 }, n)?.text ?? "", /\b(he|she|his|her|him)\b/i);
});

test("raceCall: the flag, the final lap, the lead and places, nothing once you are across the line", () => {
  const R = (id, place, laps, extra = {}) => ({ id, name: `Car ${id}`, place, laps, ...extra });
  // a place gained, lost, and the lead
  assert.deepEqual(raceCall([R(1, 3, 0), R(2, 2, 0)], [R(1, 2, 0), R(2, 3, 0)], 1, 3), { text: "⬆️ Up to P2!", tone: "good", place: true });
  assert.deepEqual(raceCall([R(1, 2, 0)], [R(1, 3, 0)], 1, 3), { text: "⬇️ Down to P3", tone: "bad", place: true });
  assert.equal(raceCall([R(1, 2, 1)], [R(1, 1, 1)], 1, 3).text, "🥇 You take the lead!");
  // the final lap starts (laps done goes to laps - 1), never in a one-lap race
  assert.deepEqual(raceCall([R(1, 2, 1)], [R(1, 2, 2)], 1, 3), { text: "🔔 Final lap!", tone: "good" });
  assert.equal(raceCall([R(1, 2, 0)], [R(1, 2, 0)], 1, 1), null);
  // someone else takes the flag (once), you never hear it about yourself, and nothing after your own finish
  const won = [R(2, 1, 3, { result: { ms: 61000 } }), R(1, 2, 2)];
  assert.equal(raceCall([R(2, 1, 2), R(1, 2, 2)], won, 1, 3).text, "🏁 Car 2 takes the flag!");
  assert.equal(raceCall(won, won, 1, 3), null);
  assert.equal(raceCall([R(1, 1, 2)], [R(1, 1, 3, { result: { ms: 60000 } })], 1, 3), null);
  // nothing to say: same place, no seat, no race before
  assert.equal(raceCall([R(1, 2, 1)], [R(1, 2, 1)], 1, 3), null);
  assert.equal(raceCall([R(1, 2, 1)], [R(1, 2, 1)], 9, 3), null);
  assert.equal(raceCall(null, [R(1, 1, 0)], 1, 3), null);
});

test("raceCall: Send Racing calls it on each race update, places spaced out", () => {
  const src = fs.readFileSync(new URL("../../public/js/racing/main.js", import.meta.url), "utf8");
  assert.match(src, /raceCall\(was\.racers, v\.racers, S\.seat, v\.laps\)/);
  assert.match(src, /performance\.now\(\) - placeCallAt > 3000/);
});
