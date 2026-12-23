// The Sendy Universe cast as every game's CPU players (public/js/meta/npc-draft.js, meta/cast.mjs): who they are, no NPC
// in two places at once (one match, or every match and race on the server), a fresh draw each time that rotates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDraft, castOf, playerName, lineOf } from "../../public/js/meta/npc-draft.js";
import { CAST } from "../cast.mjs";
import { createSports } from "../sports.mjs";
import { createRacing } from "../racing.mjs";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

const NPCS = JSON.parse(readFileSync(new URL("../npcs.json", import.meta.url), "utf8")).npcs;
const NAMES = new Set(CAST.map((c) => c.name));
const lcg = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test("cast: every NPC of npcs.json (islands and Sendlands), by name, in colours of their own, with short lines", () => {
  assert.equal(CAST.length, NPCS.length);
  // (a guild's or a shop's keeper plays under a fighter's name, spelled the American way)
  assert.deepEqual(CAST.map((c) => [c.id, c.name]), NPCS.map((n) => [n.id, playerName(n.name)]));
  assert.deepEqual(["Attack Guild", "Defence Guild", "Armourer", "the WAGMI Wizard", "Pip"].map(playerName), ["Attack Master", "Defense Master", "Armorer", "The WAGMI Wizard", "Pip"]);
  assert.ok(CAST.every((c) => !/ Guild$|[Dd]efence|[Aa]rmour/.test(`${c.name}|${c.lines.join("|")}`)));
  assert.equal(new Set(CAST.map((c) => c.name)).size, CAST.length, "no two under one name");
  for (const c of CAST) {
    for (const k of ["primary", "secondary", "accent"]) assert.match(c.colors?.[k] ?? "", /^#[0-9a-f]{6}$/i, `${c.id} ${k}`);
    assert.ok(c.lines.length && c.lines.every((s) => s.length <= 90), c.id);
  }
  // a Sendlands NPC wears its own dress's colours
  const sage = NPCS.find((n) => n.id === "sage");
  assert.deepEqual(castOf([sage])[0].colors, sage.dress.colors);
  assert.ok(CAST[0].lines.includes(lineOf(CAST[0], () => 0.5)));
});

test("draft: none twice in a match; none in two matches at once while any is free; let go when it's over", () => {
  const d = createDraft({ cast: CAST, random: lcg(5) });
  const a = d.take("a", 21), b = d.take("b", 21), c = d.take("c", CAST.length - 42); // (the third takes the rest: the whole cast is out)
  const all = [...a, ...b, ...c].map((x) => x.id);
  assert.equal(new Set(all).size, CAST.length, "the whole cast in three matches: every one once");
  // a leaver's stand-in: never one already in that match
  const [sub] = d.take("a", 1);
  assert.ok(sub && !a.some((x) => x.id === sub.id));
  // every NPC out: the overflow takes the least-busy, still none twice within one holder
  const d2 = d.take("d", 5);
  assert.equal(new Set(d2.map((x) => x.id)).size, 5);
  // b's match ends: its NPCs are free for the next one (the overflow's six aside, still out in "a" and "d")
  d.release("b");
  assert.equal(d.held("b").length, 0);
  const out = new Set([...d2, sub].map((x) => x.id)), free = d.take("e", 21 - b.filter((x) => out.has(x.id)).length);
  assert.ok(free.every((x) => b.some((y) => y.id === x.id) && !out.has(x.id)), "the next match gets the free ones");
  for (const h of ["a", "c", "d", "e"]) d.release(h);
  assert.equal(d.busy().length, 0);
  // one NPC let go (a box taken by someone late), the rest stay
  const r = d.take("r", 4);
  d.release("r", [r[0].id]);
  assert.deepEqual(d.held("r").map((x) => x.id), r.slice(1).map((x) => x.id));
  // a holder forgotten for hours lets go by itself
  const clock = clockAt(), d3 = createDraft({ cast: CAST, random: lcg(9), clock });
  d3.take({}, 10);
  clock.advance(4 * 3600e3);
  d3.take("next", 1);
  assert.equal(d3.busy().length, 1);
});

test("draft: a fresh random draw each match that rotates: everyone plays, nobody hogs it, the last match's players rest", () => {
  const d = createDraft({ cast: CAST, random: lcg(17) });
  const count = new Map(CAST.map((c) => [c.id, 0]));
  let prev = [], overlap = 0, seenBy = 0;
  const N = 3000;
  for (let k = 0; k < N; k++) {
    const got = d.take("m", 6).map((x) => x.id);
    d.release("m");
    for (const id of got) count.set(id, count.get(id) + 1);
    overlap += got.filter((id) => prev.includes(id)).length;
    prev = got;
    if (!seenBy && [...count.values()].every((v) => v > 0)) seenBy = k + 1;
  }
  const v = [...count.values()], mean = (N * 6) / CAST.length;
  assert.ok(seenBy && seenBy <= 30, `everyone played within 30 matches (${seenBy})`);
  assert.ok(Math.min(...v) > mean * 0.8 && Math.max(...v) < mean * 1.2, `spread ${Math.min(...v)}–${Math.max(...v)} round ${mean}`);
  // a plain shuffle would repeat 6·6/60 = 0.6 a match: the draft rests who just played
  assert.ok(overlap / N < 0.05, `repeats a match ${overlap / N}`);
  // and it isn't a fixed order: two drafts with other seeds draw other line-ups
  const a = createDraft({ cast: CAST, random: lcg(1) }).take("x", 6), b = createDraft({ cast: CAST, random: lcg(2) }).take("x", 6);
  assert.notDeepEqual(a.map((x) => x.id), b.map((x) => x.id));
});

test("one draft across the server: two Send Sports matches and a Send Racing race at once never share an NPC; a leaver's stand-in is one too", async () => {
  const clock = clockAt(), st = store(clock), random = lcg(3), draft = createDraft({ cast: CAST, random });
  const sp = createSports({ db: st.db, clock, random, draft });
  const rc = createRacing({ db: null, clock, random, draft });
  try {
    const page = async (account) => {
      const ws = { sent: [], send(x) { this.sent.push(JSON.parse(x)); }, on() {}, ping() {} };
      return sp.connect(ws, {}, async () => ({ account, name: `@p${account}` }));
    };
    const room = (pl) => pl.ws.sent.filter((m) => m.op === "room").at(-1)?.room;
    const a = await page(7), b = await page(8), c = await page(9);
    clock.advance(300), sp.onMsg(a, { op: "solo", sport: "soccer", size: 11, level: "pro" });
    clock.advance(300), sp.onMsg(b, { op: "new", sport: "hoops", size: 5 });
    clock.advance(300), sp.onMsg(c, { op: "join", code: room(b).code, sport: "hoops" });
    for (const p of [b, c]) clock.advance(300), sp.onMsg(p, { op: "ready", ready: true });
    const soccer = room(a).live.roster, hoops = room(b).live.roster;
    const npcs = [...soccer, ...hoops].filter((r) => !r.human);
    assert.equal(npcs.length, 21 + 8);
    assert.ok(npcs.every((r) => NAMES.has(r.name) && r.npc && r.colors?.primary), "every CPU player a named NPC in its colours");
    assert.equal(new Set(npcs.map((r) => r.npc)).size, npcs.length, "none twice, in one match or across both");
    // a race at the same time: its NPCs are none of those
    const ws = fakeSocket();
    await rc.connect(ws, null, async () => null);
    ws.msg({ op: "new", course: "harbour", laps: 1, npcs: 7, level: "normal" });
    ws.msg({ op: "ready", ready: true });
    const racers = ws.sent.filter((m) => m.op === "race").at(-1).race.racers.filter((r) => r.npc);
    assert.equal(racers.length, 7);
    assert.ok(racers.every((r) => NAMES.has(r.name)));
    const busy = new Set(npcs.map((r) => r.name));
    assert.ok(racers.every((r) => !busy.has(r.name)), "nobody races while they play");
    assert.equal(draft.busy().length, 21 + 8 + 7);
    // one leaves the basketball: an NPC (not "(NPC)") plays on, one nobody else has
    clock.advance(300), sp.onMsg(c, { op: "leave" });
    const M = sp.rooms.get(room(b).code).match, sub = M.S.ath.find((x) => x.key === String(c.id));
    assert.ok(sub.npc && NAMES.has(sub.name) && !/\(NPC\)/.test(sub.name));
    assert.equal(new Set(draft.busy()).size, 21 + 8 + 7 + 1);
    assert.equal(room(b).live.rv, 1, "the pages hear the roster changed");
    // the practice match ends when its player goes: its NPCs are free again
    clock.advance(300), sp.onMsg(a, { op: "leave" });
    assert.equal(draft.busy().length, 8 + 7 + 1);
  } finally {
    st.close();
  }
});
